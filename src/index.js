/**
 * Public API of @neomanex/vitepress-docs-lint.
 *
 * The checks are exported both per document (`lintFrontmatter`,
 * `findUnclosedElements`, pure functions over a source string) and per file
 * set (`lintFiles`, `lintRoot`), so a site build can run the same rules the
 * pre-commit hook and CI run.
 */

export { lintFrontmatter } from './frontmatter.js'
export { findUnclosedElements } from './body.js'
export { DEFAULT_WITHHOLD, ManifestError, lintFiles, lintRoot, readManifest } from './lint.js'
