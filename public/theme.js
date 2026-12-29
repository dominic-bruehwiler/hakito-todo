// Runs before the first paint so that the chosen theme never flashes.
(() => {
  const theme = localStorage.getItem('hakito.theme');
  const dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
