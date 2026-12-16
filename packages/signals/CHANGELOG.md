# @activelayer/signals

## 0.1.3

No changes in this release.

## 0.1.2

### Patch Changes

- No changes. Released together with the other packages.

## 0.1.1

### Patch Changes

Fixes from the review of 0.1.0.

- New stylesheet `@activelayer/signals/styles.css` (also `dist/activelayer-signals.css`) with the class `activelayer-offscreen`, for pages whose Content Security Policy blocks inline styles. `renderFieldsHtml({ inlineStyle: false })` renders the markup without `style` attributes.
- The collector hides the fields it creates, and the wrappers it finds, through the CSSOM instead of a `style` attribute, which such a policy allows. `applyHidingStyle()` is exported.
- Field wrappers carry the extra class `activelayer-offscreen`. Field names and the other classes are unchanged.

## 0.1.0

### Minor Changes

- Initial release.
