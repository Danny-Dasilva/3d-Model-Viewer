import "./globals.css";

export const metadata = {
  title: "Parametric Model Viewer",
  description: "Configure parametric 3D templates and export STL"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}