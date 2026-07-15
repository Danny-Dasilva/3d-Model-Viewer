/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack: (config, { isServer, webpack }) => {
    // manifold-3d ships an Emscripten module with dual Node/browser code paths.
    // Its Node-only `import("node:module")` / `require("node:fs|path|url")` calls
    // are runtime-guarded (ENVIRONMENT_IS_NODE) and never execute in the browser,
    // but webpack still fails resolving the `node:` scheme. For the client bundle
    // we strip the `node:` prefix, then stub the bare builtins to empty modules.
    // The wasm is loaded at runtime from /public/manifold.wasm via a locateFile
    // override, so no asyncWebAssembly experiment is required.
    if (!isServer) {
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^node:/, (resource) => {
          resource.request = resource.request.replace(/^node:/, "");
        })
      );
      config.resolve.fallback = {
        ...config.resolve.fallback,
        module: false,
        fs: false,
        path: false,
        url: false
      };
    }
    return config;
  }
};

export default nextConfig;
