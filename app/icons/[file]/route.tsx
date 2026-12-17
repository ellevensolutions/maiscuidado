import { ImageResponse } from "next/og";

// Gera os ícones do app (PNG) em tempo de build — sem binários no repositório.
const SIZES: Record<string, { size: number; maskable?: boolean; badge?: boolean; square?: boolean }> = {
  "icon-192.png": { size: 192 },
  "icon-512.png": { size: 512 },
  "icon-maskable-512.png": { size: 512, maskable: true },
  "apple-touch-icon.png": { size: 180, square: true },
  "badge-72.png": { size: 72, badge: true },
};

export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.keys(SIZES).map((file) => ({ file }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const cfg = SIZES[file];
  if (!cfg) return new Response("Not found", { status: 404 });
  const { size, maskable, badge, square } = cfg;
  const inner = maskable ? size * 0.76 : size;
  const bar = inner * 0.16;
  const len = inner * 0.56;
  const color = badge ? "#ffffff" : "#ffffff";

  return new ImageResponse(
    (
      <div
        style={{
          width: size,
          height: size,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          background: badge ? "transparent" : "#237566",
          borderRadius: badge || maskable || square ? 0 : size * 0.22,
        }}
      >
        <div style={{ position: "absolute", width: bar, height: len, background: color, borderRadius: bar / 2 }} />
        <div style={{ position: "absolute", width: len, height: bar, background: color, borderRadius: bar / 2 }} />
      </div>
    ),
    { width: size, height: size },
  );
}
