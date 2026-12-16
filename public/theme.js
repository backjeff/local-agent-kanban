// Define a classe "dark" no <html>: segue o VS Code (classes vscode-* no body) ou o sistema.
(function () {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    const cls = document.body ? document.body.className : '';
    const inVsCode = /\bvscode-/.test(cls);
    const dark = inVsCode ? /\bvscode-(dark|high-contrast)\b/.test(cls) : mq.matches;
    document.documentElement.classList.toggle('dark', dark);
  }
  mq.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  });
})();
