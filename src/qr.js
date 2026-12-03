import QRCode from 'qrcode';
/** สร้าง QR เป็นสตริง SVG */
export const makeQr = (url) => QRCode.toString(url, { type: 'svg', margin: 1 });
