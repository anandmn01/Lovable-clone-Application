/**
 * Builds a self-contained HTML srcDoc preview from generated project files in MinIO
 * when running locally in Docker Compose without the Kubernetes runner-pool.
 */
function buildImportMap(normalizedFiles: Record<string, string>): Record<string, string> {
  const imports: Record<string, string> = {
    react: 'https://esm.sh/react@18.3.1',
    'react-dom': 'https://esm.sh/react-dom@18.3.1',
    'react-dom/client': 'https://esm.sh/react-dom@18.3.1/client',
    'react/jsx-runtime': 'https://esm.sh/react@18.3.1/jsx-runtime',
    'react/jsx-dev-runtime': 'https://esm.sh/react@18.3.1/jsx-dev-runtime',
    'lucide-react': 'https://esm.sh/lucide-react@0.475.0?deps=react@18.3.1',
    'canvas-confetti': 'https://esm.sh/canvas-confetti@1.9.3',
    clsx: 'https://esm.sh/clsx@2.1.1',
    'tailwind-merge': 'https://esm.sh/tailwind-merge@3.0.1',
  };

  const pkgRaw = normalizedFiles['package.json'];
  if (!pkgRaw) {
    return imports;
  }

  try {
    const pkg = JSON.parse(pkgRaw) as { dependencies?: Record<string, string> };
    for (const [dep, ver] of Object.entries(pkg.dependencies ?? {})) {
      if (dep === 'react' || dep === 'react-dom' || dep in imports) {
        continue;
      }
      const cleanVer = ver.replace(/^[^0-9]*/, '');
      const versionSuffix = cleanVer ? `@${cleanVer}` : '';
      imports[dep] = `https://esm.sh/${dep}${versionSuffix}?deps=react@18.3.1,react-dom@18.3.1`;
    }
  } catch {
    // Ignore malformed package.json in partial workspaces
  }

  return imports;
}

export function buildSandboxPreviewHtml(fileContents: Record<string, string>): string | null {
  const normalizedFiles: Record<string, string> = {};
  for (const [path, content] of Object.entries(fileContents)) {
    normalizedFiles[path.replace(/^\/+/, '')] = content;
  }

  const entryPath =
    ['src/main.tsx', 'src/main.jsx', 'src/App.tsx', 'src/App.jsx', 'index.html'].find(
      (p) => typeof normalizedFiles[p] === 'string',
    ) ?? null;

  if (!entryPath) {
    return null;
  }

  if (entryPath === 'index.html' && !normalizedFiles['src/main.tsx'] && !normalizedFiles['src/App.tsx']) {
    return normalizedFiles['index.html'];
  }

  const importMapJson = JSON.stringify({ imports: buildImportMap(normalizedFiles) }, null, 2).replace(
    /<\//g,
    '<\\/',
  );
  const serializedFiles = JSON.stringify(normalizedFiles).replace(/<\//g, '<\\/');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <script src="https://cdn.tailwindcss.com"></script>
    <link href="https://cdn.jsdelivr.net/npm/daisyui@4.12.23/dist/full.min.css" rel="stylesheet" />
    <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
    <script type="importmap">
${importMapJson}
    </script>
    <style>
      body { margin: 0; background: #09090b; color: #f4f4f5; font-family: system-ui, sans-serif; }
      #preview-error { padding: 16px; margin: 16px; border-radius: 12px; background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.35); color: #fecaca; font-family: monospace; font-size: 12px; white-space: pre-wrap; display: none; }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <div id="preview-error"></div>
    <script type="module">
      const files = ${serializedFiles};
      const errorEl = document.getElementById('preview-error');
      const showError = (msg) => {
        errorEl.style.display = 'block';
        errorEl.textContent = 'Preview runtime notice:\\n' + msg;
      };
      window.addEventListener('error', (e) => showError(e.message || String(e.error)));
      window.addEventListener('unhandledrejection', (e) => showError(String(e.reason)));

      const resolveRelative = (from, spec) => {
        const base = from.split('/').slice(0, -1);
        for (const seg of spec.split('/')) {
          if (seg === '.' || !seg) continue;
          if (seg === '..') base.pop();
          else base.push(seg);
        }
        const joined = base.join('/');
        const candidates = [joined, joined + '.tsx', joined + '.ts', joined + '.jsx', joined + '.js', joined + '/index.tsx', joined + '/index.ts'];
        return candidates.find((c) => c in files) || null;
      };

      try {
        const cssContents = Object.entries(files)
          .filter(([p]) => p.endsWith('.css'))
          .map(([, c]) => c.replace(/@import[^;]+;/g, '').replace(/@plugin[^;]+;/g, ''))
          .join('\\n');
        if (cssContents.trim()) {
          const style = document.createElement('style');
          style.textContent = cssContents;
          document.head.appendChild(style);
        }

        const blobCache = {};
        const compiling = new Set();
        const compileModule = (path) => {
          if (blobCache[path]) return blobCache[path];
          if (compiling.has(path)) {
            throw new Error('Circular dependency detected while loading ' + path);
          }
          compiling.add(path);

          let code = files[path] || '';
          code = code.replace(/import\\s+['"][^'"]+\\.(?:css|scss)['"]\\s*;?/g, '');

          const isJsx = path.endsWith('.tsx') || path.endsWith('.jsx');
          const tsPreset = ['typescript', { onlyRemoveTypeImports: false }];
          const presets = isJsx
            ? [['react', { runtime: 'automatic' }], tsPreset]
            : [tsPreset];

          let transformed;
          try {
            transformed = Babel.transform(code, { filename: path, presets }).code;
          } catch (babelErr) {
            throw new Error('Compile error in ' + path + ': ' + (babelErr?.message || String(babelErr)));
          }

          const rewritten = transformed.replace(
            /(from\\s+|import\\s*\\(\\s*)(['"])(\\.[^'"]+)\\2/g,
            (full, prefix, quote, rel) => {
              const resolved = resolveRelative(path, rel);
              if (!resolved) {
                throw new Error('Missing file "' + rel + '" imported by "' + path + '"');
              }
              return prefix + quote + compileModule(resolved) + quote;
            },
          );
          const url = URL.createObjectURL(new Blob([rewritten], { type: 'text/javascript' }));
          blobCache[path] = url;
          compiling.delete(path);
          return url;
        };

        const entry = files['src/main.tsx'] ? 'src/main.tsx' : (files['src/App.tsx'] ? 'src/App.tsx' : null);
        if (entry === 'src/App.tsx') {
          const React = await import('react');
          const ReactDOM = await import('react-dom/client');
          const mod = await import(compileModule('src/App.tsx'));
          const App = mod.default;
          ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App));
        } else if (entry) {
          await import(compileModule(entry));
        } else {
          showError('No src/main.tsx or src/App.tsx found for live preview.');
        }
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        showError(msg);
      }
    </script>
  </body>
</html>`;
}
