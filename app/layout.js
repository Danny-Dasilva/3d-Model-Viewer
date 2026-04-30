import "./globals.css";

export const metadata = {
  title: "Cabinet Configurator",
  description: "Three.js cabinet configurator prototype"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
