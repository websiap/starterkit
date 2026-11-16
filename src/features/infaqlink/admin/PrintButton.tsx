/** @jsxImportSource react */

import { Printer } from "lucide-react";
import { Button } from "@/ui/components/button";

export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer /> Cetak
    </Button>
  );
}
