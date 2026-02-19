# Changelog

## 0.1.0 - 2026-02-19

- Initial `LabelStudio` singleton API with service discovery and printing.
- Fluent `Label` builder for text, barcode, QR, and image objects.
- JSON template rendering helper with `{{token}}` replacement.
- JSON-to-builder converter: `LabelStudio.convertJsonToJs(...)`.
- Printer selection fallback to first discovered printer.
