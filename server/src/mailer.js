import nodemailer from 'nodemailer';

// E-Mail-Versand über SMTP (Zugangsdaten aus den Umgebungsvariablen).
// Ohne SMTP_HOST ist der Serverversand deaktiviert; die Oberfläche bietet dann den Versand
// über das lokale E-Mail-Programm (mailto-Entwurf) an.

export function isMailConfigured() {
  return Boolean(String(process.env.SMTP_HOST || '').trim());
}

export function mailConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const secureRaw = String(process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureRaw ? secureRaw === 'true' || secureRaw === '1' : port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '');
  const from = String(process.env.SMTP_FROM || '').trim() || user || 'Galamanager <noreply@galamanager.local>';
  return { host, port, secure, user, pass, from };
}

export async function sendMail({ to, subject, text, attachments = [] }) {
  if (!isMailConfigured()) {
    const err = new Error(
      'E-Mail-Versand ist auf dem Server nicht konfiguriert (SMTP_HOST fehlt). Bitte SMTP-Zugangsdaten in der Installation hinterlegen oder den Entwurf im E-Mail-Programm öffnen.'
    );
    err.code = 'SMTP_NOT_CONFIGURED';
    throw err;
  }
  const cfg = mailConfig();
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: cfg.user || cfg.pass ? { user: cfg.user, pass: cfg.pass } : undefined,
  });
  return transport.sendMail({
    from: cfg.from,
    to,
    subject,
    text,
    attachments,
  });
}
