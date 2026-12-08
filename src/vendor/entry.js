// Entry for the bundled parser. scripts/bundle-parser.mjs bundles this file into src/vendor/mdast.js, so src/ runs
// with no node_modules. Do not import the packages below anywhere else.
export { fromMarkdown } from 'mdast-util-from-markdown'
export { gfm } from 'micromark-extension-gfm'
export { gfmFromMarkdown } from 'mdast-util-gfm'
