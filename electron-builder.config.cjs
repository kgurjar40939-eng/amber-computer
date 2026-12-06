// Windows installer for Amber: per-user NSIS (no admin rights), with an uninstaller.
// Unsigned: code-signing certificates cost money, so Windows SmartScreen warns once
// (README → Install). Run with `npm run dist`.
//
// `npm run dist:test` (an unpacked --dir build) keeps the Node inspector switch on so
// Playwright can drive the packaged app in tests; installers are always built without it.
const testBuild = process.argv.includes('--dir')

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'app.amber.computer',
  productName: 'Amber Computer',
  copyright: 'Copyright © 2026 Kartik Gurjar.',
  directories: { output: testBuild ? 'dist/test' : 'dist', buildResources: 'resources' },
  files: [
    'out/main/**',
    'out/preload/**',
    'out/renderer/**',
    'resources/**',
    'package.json',
    // Amber uses only pdf.js's Node ("legacy") build for text, plus its character maps and fonts.
    '!node_modules/pdfjs-dist/{build,web,image_decoders,types}/**',
    '!node_modules/pdfjs-dist/legacy/{web,image_decoders}/**',
    '!node_modules/**/*.{map,d.ts,d.mts}',
  ],
  // The interface is English; Hindi kept for system dialogs. (Chromium ships ~55 locales.)
  electronLanguages: ['en-US', 'en-GB', 'hi'],
  asar: true,
  // pdf.js loads its worker as a separate module file; keep it outside the archive.
  asarUnpack: ['node_modules/pdfjs-dist/**'],
  extraResources: [
    { from: 'resources/THIRD_PARTY_NOTICES.txt', to: 'THIRD_PARTY_NOTICES.txt' },
    { from: 'LICENSE', to: 'LICENSE.txt' },
    // The fictional sample project; the app copies it into its data folder on first run.
    { from: 'sample-project', to: 'sample-project', filter: ['**/*', '!.amber-state.json'] },
    // A recorded real run for "Load demo data" (npm run make-demo-snapshot).
    { from: 'demo-snapshot', to: 'demo-snapshot' },
    // A messy delivery file for trying "Check your own file" on the Live monitor.
    { from: 'docs/dataset/live/test-upload-deliveries.csv', to: 'live-test/test-upload-deliveries.csv' },
  ],
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'resources/icon.ico',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'Amber Computer',
    uninstallDisplayName: 'Amber Computer',
    installerIcon: 'resources/icon.ico',
    uninstallerIcon: 'resources/icon.ico',
    license: 'LICENSE',
    // Your conversations and settings stay unless you delete them (Privacy → Delete all data).
    deleteAppDataOnUninstall: false,
    artifactName: 'Amber-Computer-Setup-${version}.exe',
  },
  // Electron security fuses (https://www.electronjs.org/docs/latest/tutorial/fuses).
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: testBuild,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  publish: null,
}
