/** @jsxImportSource react */
import { qrSvgDataUrl } from "@/features/infaqlink/site/lib/qr";

interface QRCodeProps {
  data: string;
  size?: number;
}

export const QRCode = ({ data, size = 300 }: QRCodeProps) => {
  return (
    <div className="qr-container animate-scale-in">
      <img
        src={qrSvgDataUrl(data)}
        alt="QR Code Pembayaran"
        width={size}
        height={size}
        className="rounded-xl"
      />
    </div>
  );
};
