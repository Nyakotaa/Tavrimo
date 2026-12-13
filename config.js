// Set campusBase to an absolute HTTPS address in the native build.
window.TAVRIMO_CONFIG = {
  campusBase: /\.github\.io$/i.test(location.hostname)
    ? 'https://tavrimo-rea-sync.onrender.com/api/campus/' : '/api/campus/',
  ...window.TAVRIMO_CONFIG
};
