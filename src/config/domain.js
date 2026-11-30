// Store-wide settings shared by the server (server/api.js) and the React
// app. Keep it free of browser-only APIs: Node imports it too. Changing a
// rule here changes it on both sides at once.
export const STORE = {
  appName: 'VoltCart',
  emoji: '⚡',
  tagline: 'Gadgets that keep up with you. Free shipping over $99.',

  maxQtyPerLine: 10, // most units of one variant per order
  maxLines: 20, // most distinct variants per order
  lowStockThreshold: 5, // "Only N left" badge at or below this

  // Countries the shipping form accepts (ISO code -> label).
  countries: {
    US: 'United States',
    CA: 'Canada',
    GB: 'United Kingdom',
    AE: 'United Arab Emirates',
    DE: 'Germany',
    AU: 'Australia',
  },

  requirePayment: true, // show the demo card form (only last4 reaches the server)
};

// Option values of a variant as one readable label: "Black · 256 GB".
export const variantLabel = (options) => Object.values(options ?? {}).join(' · ');
