//@ts-check
'use strict';

const { resolve } = require('path');

const dist = resolve(__dirname, 'dist');

/**
 * Both bundles are built the same way except for where they run: the extension in the editor's node,
 * the page in a webview. What differs is passed in; what does not is written once.
 * @param {{ entry: string, file: string, target: 'node' | 'web', test: RegExp, extensions: string[], loaderOptions?: object, extra?: object }} part
 * @returns {import('webpack').Configuration}
 */
function bundle({ entry, file, target, test, extensions, loaderOptions, extra }) {
  return {
    mode: 'none',
    target,
    entry,
    output: { path: dist, filename: file },
    resolve: { extensions },
    module: {
      rules: [{ test, exclude: /node_modules/, loader: 'ts-loader', options: loaderOptions }],
    },
    devtool: 'nosources-source-map',
    infrastructureLogging: { level: 'log' },
    ...extra,
  };
}

/** The extension: loaded by the editor, which provides the `vscode` module itself. */
const extension = bundle({
  entry: './src/extension.ts',
  file: 'extension.js',
  target: 'node',
  test: /\.ts$/,
  extensions: ['.ts', '.js'],
  extra: {
    output: { path: dist, filename: 'extension.js', libraryTarget: 'commonjs2' },
    // a host module the plain tests compile alone names its sibling with the extension the compiled file has (`./realPlace.js`)
    resolve: { extensions: ['.ts', '.js'], extensionAlias: { '.js': ['.ts', '.js'] } },
    externals: { vscode: 'commonjs vscode' },
    // the host modules import each other as './x.js' so that their compiled form loads in the plain tests; webpack reads the TypeScript source behind that name
    resolve: { extensions: ['.ts', '.js'], extensionAlias: { '.js': ['.ts', '.js'] } },
  },
});

/**
 * The chat's page: the view from chat-view, run in the webview. A webview is a browser page with no
 * `process`, so the libraries' NODE_ENV checks are decided here, at build time.
 */
const page = bundle({
  entry: './src/webview/main.ts',
  file: 'webview.js',
  target: 'web',
  test: /\.tsx?$/,
  extensions: ['.ts', '.tsx', '.js'],
  loaderOptions: { configFile: resolve(__dirname, 'tsconfig.webview.json') },
  extra: {
    resolve: { extensions: ['.ts', '.tsx', '.js'], extensionAlias: { '.js': ['.ts', '.tsx', '.js'] } },
    optimization: { nodeEnv: 'production' },
  },
});

/**
 * The project page: the view from project-view, run in the webview, reached through the bridge. Built like the chat's page.
 */
const projectPage = bundle({
  entry: './src/webview/project.ts',
  file: 'project-webview.js',
  target: 'web',
  test: /\.tsx?$/,
  extensions: ['.ts', '.tsx', '.js'],
  loaderOptions: { configFile: resolve(__dirname, 'tsconfig.webview.json') },
  extra: {
    resolve: { extensions: ['.ts', '.tsx', '.js'], extensionAlias: { '.js': ['.ts', '.tsx', '.js'] } },
    optimization: { nodeEnv: 'production' },
  },
});

/**
 * The screens page: the Svelte App from studio-screens, run in the webview and reached through the bridge. Built like the project page,
 * with ts-loader for the TypeScript and svelte-loader for the .svelte files of the package.
 */
const screensPage = bundle({
  entry: './src/webview/screens.ts',
  file: 'screens-webview.js',
  target: 'web',
  test: /\.tsx?$/,
  extensions: ['.ts', '.js', '.svelte'],
  extra: {
    module: {
      rules: [
        { test: /\.ts$/, exclude: /node_modules/, loader: 'ts-loader', options: { configFile: resolve(__dirname, 'tsconfig.webview.json') } },
        { resourceQuery: /raw/, type: 'asset/source' },
        { test: /\.m?js$/, resolve: { fullySpecified: false } },
        { test: /\.svelte$/, loader: 'svelte-loader', options: { compilerOptions: { css: 'injected' }, emitCss: false } },
      ],
    },
    resolve: {
      extensions: ['.ts', '.js', '.svelte'],
      extensionAlias: { '.js': ['.ts', '.js', '.svelte'] },
      conditionNames: ['svelte', 'browser', 'import', 'module', 'default'],
      mainFields: ['svelte', 'browser', 'module', 'main'],
    },
    optimization: { nodeEnv: 'production' },
  },
});

module.exports = [extension, page, projectPage, screensPage];
