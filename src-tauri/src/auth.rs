//! Microsoft sign-in for native apps: authorization code flow with PKCE in the
//! system browser and a one-time loopback listener (RFC 8252).
//!
//! The refresh token never reaches the web view. It is stored in the system
//! keychain; TypeScript only gets short-lived access tokens.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use url::Url;

/// Fixed at compile time: a manipulated web view must not be able to redirect the refresh token.
const AUTHORITY: &str = match option_env!("MS_AUTHORITY") {
    Some(authority) => authority,
    None => "https://login.microsoftonline.com/common",
};
const SCOPES: &str = "openid profile offline_access User.Read Tasks.ReadWrite";
const KEYCHAIN_SERVICE: &str = "app.hakito.desktop";
const KEYCHAIN_USER: &str = "refresh-token";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);
/// Renew early so that a token does not expire on its way to the server.
const MARGIN: Duration = Duration::from_secs(300);

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum ErrorKind {
    /// The user has to sign in again.
    Auth,
    /// No connection or a server problem; worth another try.
    Network,
    Other,
}

/// Mirrored by `NativeError` in `src/auth/desktop.ts`.
#[derive(Debug, Serialize)]
pub struct AuthError {
    kind: ErrorKind,
    message: String,
}

impl AuthError {
    fn auth(message: impl ToString) -> Self {
        Self { kind: ErrorKind::Auth, message: message.to_string() }
    }
    fn other(message: impl ToString) -> Self {
        Self { kind: ErrorKind::Other, message: message.to_string() }
    }
}

impl From<reqwest::Error> for AuthError {
    fn from(error: reqwest::Error) -> Self {
        Self { kind: ErrorKind::Network, message: error.to_string() }
    }
}

type Result<T> = std::result::Result<T, AuthError>;

struct AccessToken {
    value: String,
    expires: Instant,
}

/// The lock also makes sure that only one refresh runs at a time.
#[derive(Default)]
pub struct Session(Mutex<Option<AccessToken>>);

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: u64,
}

#[derive(Deserialize)]
struct ErrorResponse {
    error: String,
    error_description: Option<String>,
}

#[tauri::command]
pub async fn auth_sign_in(app: AppHandle, session: State<'_, Session>, client_id: String) -> Result<()> {
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(AuthError::other)?;
    let port = listener.local_addr().map_err(AuthError::other)?.port();
    // Microsoft ignores the port of "http://localhost" redirects of desktop apps.
    let redirect_uri = format!("http://localhost:{port}");
    let verifier = random_string()?;
    let state = random_string()?;

    let mut url = Url::parse(&format!("{AUTHORITY}/oauth2/v2.0/authorize")).map_err(AuthError::other)?;
    url.query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("response_type", "code")
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("scope", SCOPES)
        .append_pair("code_challenge", &challenge(&verifier))
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &state)
        .append_pair("prompt", "select_account");
    app.opener().open_url(url.as_str(), None::<&str>).map_err(AuthError::other)?;

    let code = tokio::time::timeout(SIGN_IN_TIMEOUT, wait_for_code(&listener, &state))
        .await
        .map_err(|_| AuthError::other("Timed out"))??;
    let tokens = request_tokens(&[
        ("client_id", client_id.as_str()),
        ("scope", SCOPES),
        ("grant_type", "authorization_code"),
        ("code", &code),
        ("redirect_uri", &redirect_uri),
        ("code_verifier", &verifier),
    ])
    .await?;
    *session.0.lock().await = Some(store(tokens).await?);
    Ok(())
}

#[tauri::command]
pub async fn auth_access_token(
    session: State<'_, Session>,
    client_id: String,
    force_refresh: bool,
) -> Result<String> {
    let mut current = session.0.lock().await;
    if let Some(token) = current.as_ref()
        && !force_refresh
        && token.expires > Instant::now() + MARGIN
    {
        return Ok(token.value.clone());
    }
    let refresh = keychain(|entry| entry.get_password())
        .await?
        .ok_or_else(|| AuthError::auth("Not signed in"))?;
    let tokens = request_tokens(&[
        ("client_id", client_id.as_str()),
        ("scope", SCOPES),
        ("grant_type", "refresh_token"),
        ("refresh_token", &refresh),
    ])
    .await?;
    let token = store(tokens).await?;
    let value = token.value.clone();
    *current = Some(token);
    Ok(value)
}

#[tauri::command]
pub async fn auth_sign_out(session: State<'_, Session>) -> Result<()> {
    *session.0.lock().await = None;
    keychain(|entry| entry.delete_credential()).await?;
    Ok(())
}

/// Runs a keychain operation off the async threads. A missing entry is `None`.
async fn keychain<T: Send + 'static>(
    action: impl FnOnce(&keyring::Entry) -> keyring::Result<T> + Send + 'static,
) -> Result<Option<T>> {
    let run = move || match keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_USER).and_then(|entry| action(&entry)) {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(AuthError::other(error)),
    };
    tauri::async_runtime::spawn_blocking(run).await.map_err(AuthError::other)?
}

/// Saves the refresh token, which changes with every use, and returns the access token.
async fn store(tokens: TokenResponse) -> Result<AccessToken> {
    if let Some(refresh) = tokens.refresh_token {
        keychain(move |entry| entry.set_password(&refresh)).await?;
    }
    Ok(AccessToken {
        value: tokens.access_token,
        expires: Instant::now() + Duration::from_secs(tokens.expires_in),
    })
}

async fn request_tokens(form: &[(&str, &str)]) -> Result<TokenResponse> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(30)).build()?;
    let response = client.post(format!("{AUTHORITY}/oauth2/v2.0/token")).form(form).send().await?;
    if response.status().is_success() {
        return Ok(response.json().await?);
    }
    if response.status().is_server_error() {
        return Err(response.error_for_status().map(|_| AuthError::other("")).unwrap_or_else(AuthError::from));
    }
    let body: ErrorResponse = response.json().await?;
    let message = body.error_description.unwrap_or(body.error);
    Err(AuthError::auth(message.lines().next().unwrap_or_default()))
}

/// Accepts connections until one carries the answer for our `state`; others get a 404.
async fn wait_for_code(listener: &TcpListener, state: &str) -> Result<String> {
    loop {
        let (mut stream, _) = listener.accept().await.map_err(AuthError::other)?;
        // Browsers open spare connections that never send anything.
        let read = tokio::time::timeout(Duration::from_secs(5), read_target(&mut stream)).await;
        let Ok(Some(target)) = read else { continue };
        match parse_callback(&target, state) {
            Some(result) => {
                respond(&mut stream, "200 OK", DONE_PAGE).await;
                return result.map_err(AuthError::auth);
            }
            None => respond(&mut stream, "404 Not Found", "").await,
        }
    }
}

/// Request target of an HTTP request, e.g. `/?code=...`.
async fn read_target(stream: &mut TcpStream) -> Option<String> {
    let mut data = Vec::new();
    let mut chunk = [0; 2048];
    while !data.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = stream.read(&mut chunk).await.ok()?;
        if n == 0 || data.len() > 64 * 1024 {
            return None;
        }
        data.extend_from_slice(&chunk[..n]);
    }
    let line = String::from_utf8_lossy(&data);
    let mut parts = line.lines().next()?.split(' ');
    (parts.next()? == "GET").then(|| parts.next().map(str::to_owned))?
}

/// `None` if the request is not the answer we are waiting for.
fn parse_callback(target: &str, state: &str) -> Option<std::result::Result<String, String>> {
    let url = Url::parse("http://localhost").ok()?.join(target).ok()?;
    let get = |name: &str| url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned());
    if get("state")? != state {
        return None;
    }
    match get("code") {
        Some(code) => Some(Ok(code)),
        None => Some(Err(get("error_description").or_else(|| get("error"))?)),
    }
}

const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><meta name=color-scheme content='light dark'>\
<title>Hakito</title><style>body{font:16px system-ui;display:grid;place-content:center;height:90vh;text-align:center}</style>\
<h1>&#10003; Hakito</h1><p>You can close this tab. / Du kannst diesen Tab schließen.</p>";

async fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
         Cache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all((head + body).as_bytes()).await;
    let _ = stream.shutdown().await;
}

fn random_string() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(AuthError::other)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Example from RFC 7636, appendix B.
    #[test]
    fn pkce_challenge() {
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn callback_needs_the_right_state() {
        assert_eq!(parse_callback("/?code=a%2Bb&state=s", "s"), Some(Ok("a+b".into())));
        assert_eq!(parse_callback("/?code=a&state=other", "s"), None);
        assert_eq!(parse_callback("/favicon.ico", "s"), None);
        assert_eq!(parse_callback("/?error=access_denied&state=s", "s"), Some(Err("access_denied".into())));
    }

    #[test]
    fn listener_ignores_strangers() {
        tauri::async_runtime::block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let browser = tauri::async_runtime::spawn(async move {
                let mut answers = Vec::new();
                for path in ["/favicon.ico", "/?code=evil&state=x", "/?code=good&state=s"] {
                    let mut stream = TcpStream::connect(address).await.unwrap();
                    stream.write_all(format!("GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n").as_bytes()).await.unwrap();
                    let mut answer = String::new();
                    stream.read_to_string(&mut answer).await.unwrap();
                    answers.push(answer[9..12].to_owned());
                }
                answers
            });
            assert_eq!(wait_for_code(&listener, "s").await.unwrap(), "good");
            assert_eq!(browser.await.unwrap(), ["404", "404", "200"]);
        });
    }
}
