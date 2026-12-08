export const metadata = { title: 'Todos' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui', maxWidth: 560, margin: '40px auto' }}>
        <nav style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
          <a href="/">Todos</a>
          <a href="/lists">Lists</a>
        </nav>
        {children}
      </body>
    </html>
  );
}
