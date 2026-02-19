class LabelElementBuilder {
  constructor(label, object) {
    this.label = label;
    this.object = object;
  }

  at(left, top) {
    this.object.left = left;
    this.object.top = top;
    return this;
  }

  size(value) {
    if (isTextType(this.object.type)) {
      this.object.fontSize = value;
      this.object.scaleX = 1;
      this.object.scaleY = 1;
    } else {
      this.object.width = value;
      this.object.height = value;
    }
    return this;
  }

  dimensions(width, height) {
    this.object.width = width;
    this.object.height = height;
    if (isTextType(this.object.type)) {
      this.object.autoFitBoxWidth = width;
      this.object.autoFitBoxHeight = height;
      this.object.scaleX = 1;
      this.object.scaleY = 1;
    }
    return this;
  }

  scale(x, y = x) {
    this.object.scaleX = x;
    this.object.scaleY = y;
    return this;
  }

  color(fill) {
    this.object.fill = fill;
    return this;
  }

  font(family) {
    this.object.fontFamily = family;
    return this;
  }

  weight(fontWeight) {
    this.object.fontWeight = fontWeight;
    return this;
  }

  align(value) {
    this.object.textAlign = value;
    return this;
  }

  autoFit(enabled = true, box = {}) {
    this.object.autoFit = !!enabled;
    if (box.width != null) {
      this.object.autoFitBoxWidth = box.width;
      if (this.object.width == null) this.object.width = box.width;
    }
    if (box.height != null) {
      this.object.autoFitBoxHeight = box.height;
      if (this.object.height == null) this.object.height = box.height;
    }
    return this;
  }

  options(opts = {}) {
    Object.assign(this.object, opts);
    return this;
  }

  done() {
    return this.label;
  }
}

class LabelStudioError extends Error {
  constructor(message, { code, status, cause } = {}) {
    super(message);
    this.name = 'LabelStudioError';
    this.code = code;
    this.status = status;
    this.cause = cause;
  }
}

class ServiceUnavailableError extends LabelStudioError {
  constructor(baseUrl, cause) {
    super(`LabelStudio service is unavailable at ${baseUrl}. Is the backend running?`, {
      code: 'SERVICE_UNAVAILABLE',
      cause
    });
    this.name = 'ServiceUnavailableError';
  }
}

class DiscoveryError extends LabelStudioError {
  constructor(message, code) {
    super(message, { code });
    this.name = 'DiscoveryError';
  }
}

function isTextType(type) {
  return type === 'i-text' || type === 'textbox' || type === 'text';
}

function toCodeLiteral(value) {
  return JSON.stringify(value);
}

function buildAddCall(object, labelVarName) {
  // Normalize JSON object types into the nearest fluent builder call.
  const type = object?.type;
  const options = { ...object };

  if (isTextType(type)) {
    const text = options.text ?? '';
    delete options.text;
    return `${labelVarName}.addText(${toCodeLiteral(text)}, ${JSON.stringify(options)}).done();`;
  }

  if (type === 'qrcode') {
    const data = options.barcodeData ?? '';
    delete options.type;
    delete options.barcodeData;
    delete options.barcodeType;
    return `${labelVarName}.addQrCode(${toCodeLiteral(data)}, ${JSON.stringify(options)}).done();`;
  }

  if (type === 'barcode') {
    const data = options.barcodeData ?? '';
    delete options.type;
    delete options.barcodeData;
    return `${labelVarName}.addBarcode(${toCodeLiteral(data)}, ${JSON.stringify(options)}).done();`;
  }

  if (type === 'image' && options.isBarcode && options.barcodeType === 'qrcode') {
    const data = options.barcodeData ?? '';
    delete options.type;
    delete options.barcodeData;
    delete options.barcodeType;
    delete options.isBarcode;
    return `${labelVarName}.addQrCode(${toCodeLiteral(data)}, ${JSON.stringify(options)}).done();`;
  }

  if (type === 'image' && options.isBarcode) {
    const data = options.barcodeData ?? '';
    delete options.type;
    delete options.barcodeData;
    delete options.isBarcode;
    return `${labelVarName}.addBarcode(${toCodeLiteral(data)}, ${JSON.stringify(options)}).done();`;
  }

  if (type === 'image') {
    const src = options.src ?? '';
    delete options.type;
    delete options.src;
    return `${labelVarName}.addImage(${toCodeLiteral(src)}, ${JSON.stringify(options)}).done();`;
  }

  return `${labelVarName}.addObject(${JSON.stringify(object)});`;
}

export function convertJsonToJs(
  payload,
  { labelVarName = 'label', facadeName = 'LabelStudio', includePrintCall = false } = {}
) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('convertJsonToJs expects a JSON object payload');
  }

  const lines = [`const ${labelVarName} = new ${facadeName}.Label();`];
  const rootObjects = payload.design?.objects || payload.objects;
  const bulkDesigns = payload.labels || payload.designs;

  if (Array.isArray(rootObjects)) {
    for (const object of rootObjects) {
      lines.push(buildAddCall(object, labelVarName));
    }
  } else if (Array.isArray(bulkDesigns) && bulkDesigns.length > 0) {
    // Bulk mode keeps each input design as one label in the generated JS.
    lines.push('const labels = [];');
    lines.push(`const designsJson = ${JSON.stringify(bulkDesigns, null, 2)};`);
    lines.push('for (const design of designsJson) {');
    lines.push(`  const ${labelVarName}Item = new ${facadeName}.Label();`);
    lines.push(`  for (const object of design.objects || []) {`);
    lines.push(`    ${labelVarName}Item.addObject(object);`);
    lines.push('  }');
    lines.push(`  labels.push(${labelVarName}Item);`);
    lines.push('}');
  } else {
    throw new Error('Payload must include objects, design.objects, labels, or designs');
  }

  if (payload.printer) {
    lines.push(`${facadeName}.setPrinter(${toCodeLiteral(payload.printer)});`);
  }

  if (payload.label || payload.labelType) {
    lines.push(`${facadeName}.setLabel(${toCodeLiteral(payload.label || payload.labelType)});`);
  }

  if (includePrintCall) {
    if (Array.isArray(bulkDesigns) && bulkDesigns.length > 0) {
      lines.push(`await ${facadeName}.printBulk(labels, { copies: ${Number(payload.copies || 1)} });`);
    } else {
      lines.push(`await ${facadeName}.print(${labelVarName}, { copies: ${Number(payload.copies || 1)} });`);
    }
  }

  return lines.join('\n');
}

export class Label {
  constructor(initial = {}) {
    this.version = initial.version ?? 1;
    this.objects = Array.isArray(initial.objects) ? [...initial.objects] : [];
  }

  addText(text, options = {}) {
    const type = options.type || 'textbox';
    const object = {
      type,
      text,
      fill: 'black',
      fontFamily: 'Arial',
      textAlign: 'left',
      autoFit: false,
      width: type === 'textbox' && options.width == null ? 420 : options.width,
      scaleX: 1,
      scaleY: 1,
      ...options
    };

    if (isTextType(type)) {
      object.scaleX = 1;
      object.scaleY = 1;
    }

    if (isTextType(type) && object.autoFitBoxWidth == null && object.width != null) {
      object.autoFitBoxWidth = object.width;
    }
    if (isTextType(type) && object.autoFitBoxHeight == null && object.height != null) {
      object.autoFitBoxHeight = object.height;
    }

    this.objects.push(object);
    return new LabelElementBuilder(this, object);
  }

  addBarcode(data, options = {}) {
    const object = {
      type: 'barcode',
      barcodeType: options.barcodeType || 'code128',
      barcodeData: data,
      ...options
    };
    this.objects.push(object);
    return new LabelElementBuilder(this, object);
  }

  addQrCode(data, options = {}) {
    const object = {
      type: 'qrcode',
      barcodeType: 'qrcode',
      barcodeData: data,
      ...options
    };
    this.objects.push(object);
    return new LabelElementBuilder(this, object);
  }

  addImage(src, options = {}) {
    const object = {
      type: 'image',
      src,
      ...options
    };
    this.objects.push(object);
    return new LabelElementBuilder(this, object);
  }

  addObject(object) {
    this.objects.push({ ...object });
    return this;
  }

  toJSON() {
    return {
      version: this.version,
      objects: [...this.objects]
    };
  }
}

class LabelStudioClient {
  constructor({
    baseUrl = 'http://localhost:3966',
    defaultCopies = 1,
    preferredPrinters = [],
    fetchImpl = globalThis.fetch
  } = {}) {
    if (typeof fetchImpl !== 'function') {
      throw new Error('A fetch implementation is required');
    }

    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.defaultCopies = defaultCopies;
    this.preferredPrinters = preferredPrinters;
    const fetchContext = typeof window !== 'undefined' ? window : globalThis;
    this.fetch = (input, init) => fetchImpl.call(fetchContext, input, init);

    this.printers = [];
    this.labels = {};
    this.selectedPrinter = null;
    this.selectedLabel = null;
  }

  async init({ autoSelectPrinter = true } = {}) {
    console.info('[LabelStudio] init:start', {
      baseUrl: this.baseUrl,
      autoSelectPrinter
    });

    await this.health();

    const [printers, labels] = await Promise.all([
      this.getPrinters({ refresh: true }),
      this.getLabels({ refresh: true })
    ]);

    if (!Array.isArray(printers) || printers.length === 0) {
      throw new DiscoveryError(
        'No printers were found. Check printer connection and backend configuration.',
        'NO_PRINTERS'
      );
    }

    const labelCount = labels && typeof labels === 'object' ? Object.keys(labels).length : 0;
    if (labelCount === 0) {
      throw new DiscoveryError(
        'No labels were found from the backend. Check label registry/configuration.',
        'NO_LABELS'
      );
    }

    console.info('[LabelStudio] init:discovered', {
      printers: printers.length,
      labels: labelCount
    });

    if (autoSelectPrinter && !this.selectedPrinter) {
      this.selectedPrinter = this.autoSelectPrinter(printers);
      console.info('[LabelStudio] init:auto-selected-printer', {
        printer: this.selectedPrinter
      });
    }

    console.info('[LabelStudio] init:ready', {
      selectedPrinter: this.selectedPrinter,
      selectedLabel: this.selectedLabel
    });

    return {
      printers,
      labels,
      selectedPrinter: this.selectedPrinter,
      selectedLabel: this.selectedLabel
    };
  }

  async request(path, options = {}) {
    try {
      const response = await this.fetch(`${this.baseUrl}${path}`, options);
      return response;
    } catch (error) {
      throw new ServiceUnavailableError(this.baseUrl, error);
    }
  }

  async health() {
    const response = await this.request('/health');
    if (!response.ok) {
      throw new Error(`Health check failed (${response.status})`);
    }
    return response.text();
  }

  async getPrinters({ refresh = false } = {}) {
    if (!refresh && this.printers.length > 0) {
      return this.printers;
    }

    const response = await this.request('/printers');
    if (!response.ok) {
      throw new Error(`Failed to fetch printers (${response.status})`);
    }

    this.printers = await response.json();
    return this.printers;
  }

  async getLabels({ refresh = false } = {}) {
    if (!refresh && Object.keys(this.labels).length > 0) {
      return this.labels;
    }

    const response = await this.request('/labels');
    if (!response.ok) {
      throw new Error(`Failed to fetch labels (${response.status})`);
    }

    this.labels = await response.json();
    return this.labels;
  }

  autoSelectPrinter(printers) {
    if (!Array.isArray(printers) || printers.length === 0) {
      return null;
    }

    // Match preferred list first, then fall back to a DYMO match, then first printer.
    for (const preferred of this.preferredPrinters) {
      const pattern = String(preferred).toLowerCase();
      const exact = printers.find((printer) => printer.toLowerCase() === pattern);
      if (exact) return exact;

      const contains = printers.find((printer) => printer.toLowerCase().includes(pattern));
      if (contains) return contains;
    }

    const dymo = printers.find((printer) => printer.toLowerCase().includes('dymo'));
    return dymo || printers[0];
  }

  setPrinter(printerName) {
    const availablePrinters = Array.isArray(this.printers) ? this.printers : [];
    console.info('[LabelStudio] setPrinter:request', {
      requested: printerName || null,
      discovered: availablePrinters.length
    });

    if (!printerName) {
      if (availablePrinters.length === 0) {
        throw new DiscoveryError(
          'No printers available to select. Call init() first and verify printer discovery.',
          'NO_PRINTERS'
        );
      }
      this.selectedPrinter = availablePrinters[0] || null;
      console.info('[LabelStudio] setPrinter:fallback-first', {
        selected: this.selectedPrinter
      });
      return this;
    }

    // Accept both exact and partial names, with a final fallback to the first device.
    const requested = String(printerName).toLowerCase();
    const exact = availablePrinters.find((printer) => printer.toLowerCase() === requested);
    const contains = availablePrinters.find((printer) => printer.toLowerCase().includes(requested));

    if (!exact && !contains && availablePrinters.length === 0) {
      throw new DiscoveryError(
        'No printers available to select. Call init() first and verify printer discovery.',
        'NO_PRINTERS'
      );
    }

    const usedFallback = !exact && !contains && availablePrinters.length > 0;
    this.selectedPrinter = exact || contains || availablePrinters[0] || printerName;
    console.info('[LabelStudio] setPrinter:selected', {
      selected: this.selectedPrinter,
      fallback: usedFallback
    });
    return this;
  }

  setLabel(labelId) {
    this.selectedLabel = labelId;
    return this;
  }

  newLabel(initial = {}) {
    return new Label(initial);
  }

  renderTemplate(template, data = {}) {
    const clone = structuredClone(template);

    const replaceTokens = (value) => {
      if (typeof value !== 'string') {
        return value;
      }

      // Supports nested keys like {{ticket.id}}.
      return value.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (_, key) => {
        const resolved = key
          .split('.')
          .reduce((acc, part) => (acc == null ? acc : acc[part]), data);

        return resolved == null ? '' : String(resolved);
      });
    };

    const walk = (node) => {
      if (Array.isArray(node)) {
        return node.map(walk);
      }

      if (node && typeof node === 'object') {
        for (const property of Object.keys(node)) {
          node[property] = walk(node[property]);
        }
        return node;
      }

      return replaceTokens(node);
    };

    return walk(clone);
  }

  buildPayload({ design, designs, printer, label, copies } = {}) {
    const resolvedPrinter = printer || this.selectedPrinter;
    const resolvedLabel = label || this.selectedLabel;
    const resolvedCopies = Math.max(1, Number(copies || this.defaultCopies || 1));

    if (!resolvedPrinter) {
      throw new Error('No printer selected. Use setPrinter() or pass printer in options.');
    }

    if (!resolvedLabel) {
      throw new Error('No label selected. Use setLabel() or pass label in options.');
    }

    // Accept both plain JSON designs and fluent Label instances.
    const normalizeDesign = (value) => {
      if (value instanceof Label) {
        return value.toJSON();
      }
      return value;
    };

    if (design) {
      const normalized = normalizeDesign(design);
      return {
        version: normalized.version ?? 1,
        printer: resolvedPrinter,
        label: resolvedLabel,
        labelType: resolvedLabel,
        copies: resolvedCopies,
        objects: normalized.objects || []
      };
    }

    if (Array.isArray(designs) && designs.length > 0) {
      return {
        version: 1,
        printer: resolvedPrinter,
        label: resolvedLabel,
        labelType: resolvedLabel,
        copies: resolvedCopies,
        labels: designs.map((entry) => {
          const normalized = normalizeDesign(entry);
          return { objects: normalized.objects || [] };
        })
      };
    }

    throw new Error('buildPayload requires a design or a non-empty designs array');
  }

  async printJson(payload) {
    const response = await this.request('/print/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const responseBody = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(responseBody.error || `Print failed (${response.status})`);
    }

    return responseBody;
  }

  async print(design, options = {}) {
    const payload = this.buildPayload({ design, ...options });
    return this.printJson(payload);
  }

  async printBulk(designs, options = {}) {
    const payload = this.buildPayload({ designs, ...options });
    return this.printJson(payload);
  }
}

const singletonClient = new LabelStudioClient();

export class LabelStudio {
  static Label = Label;
  static Lable = Label;

  static configure(options = {}) {
    Object.assign(singletonClient, new LabelStudioClient(options));
    return this;
  }

  static init(options = {}) {
    return singletonClient.init(options);
  }

  static health() {
    return singletonClient.health();
  }

  static getPrinters(options) {
    return singletonClient.getPrinters(options);
  }

  static getLabels(options) {
    return singletonClient.getLabels(options);
  }

  static setPrinter(printerName) {
    singletonClient.setPrinter(printerName);
    return this;
  }

  static setLabel(labelId) {
    singletonClient.setLabel(labelId);
    return this;
  }

  static newLabel(initial = {}) {
    return singletonClient.newLabel(initial);
  }

  static buildPayload(options = {}) {
    return singletonClient.buildPayload(options);
  }

  static print(design, options = {}) {
    return singletonClient.print(design, options);
  }

  static printBulk(designs, options = {}) {
    return singletonClient.printBulk(designs, options);
  }

  static renderTemplate(template, data = {}) {
    return singletonClient.renderTemplate(template, data);
  }

  static convertJsonToJs(payload, options = {}) {
    return convertJsonToJs(payload, options);
  }
}

export { LabelStudioClient };
export { LabelStudioError, ServiceUnavailableError, DiscoveryError };
export default LabelStudio;
