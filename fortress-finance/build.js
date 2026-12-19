// Builds dist/FortressFinance.html: the whole app in one file (open it in any browser, works offline).
const fs = require('fs'), path = require('path');
// refresh the in-app copy of the Privacy Policy and Terms from the website pages
fs.writeFileSync(require('./legal-sync.js').OUT, require('./legal-sync.js').generate());
const W = p => fs.readFileSync(path.join(__dirname, 'web', p), 'utf8');
let html = W('index.html');
// fonts are inlined as data: URLs so the one-file build still shows them offline
const css = W('styles.css').replace(/url\((fonts\/[\w.-]+\.woff2)\)/g, (_, f) => 'url(data:font/woff2;base64,' + fs.readFileSync(path.join(__dirname, 'web', f)).toString('base64') + ')');
html = html.replace('<link rel="stylesheet" href="styles.css">', () => '<style>\n' + css + '\n</style>');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, f) => { const js = W(f); if (/<\/script/i.test(js)) throw new Error(f + ' contains </script'); return '<script>\n' + js + '\n</script>'; });
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'FortressFinance.html'), html);
console.log('dist/FortressFinance.html', (html.length / 1024).toFixed(0) + ' KB');
