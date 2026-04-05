import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "synData — Generador de Datos Sintéticos",
  description:
    "Genera datos sintéticos con integridad relacional para PostgreSQL. Pega tu DDL o sube un archivo .sql y obtén INSERTs listos para usar.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
