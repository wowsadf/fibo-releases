import { encode } from 'uqr';
/** 주소를 QR로 그린다 */
export function qr(c: HTMLCanvasElement, text: string) {
  const { data, size } = encode(text, { ecc: 'M', border: 2 }),
    k = Math.max(3, Math.floor(180 / size));
  c.width = c.height = size * k;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#18262b';
  data.forEach((r, y) =>
    r.forEach((v, x) => {
      if (v) g.fillRect(x * k, y * k, k, k);
    }),
  );
}
