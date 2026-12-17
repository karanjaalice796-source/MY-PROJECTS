import nodemailer from 'nodemailer';

interface SmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  auth: {
    user: string;
    pass: string;
  };
}

function getSmtpOptions(): SmtpOptions | null {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD;

  if (!host && !user && !password) return null;
  if (!host || !user || !password) {
    throw new Error('SMTP_HOST, SMTP_USER and SMTP_PASSWORD must all be configured.');
  }

  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port.');
  }

  const secureSetting = process.env.SMTP_SECURE?.toLowerCase();
  if (secureSetting && secureSetting !== 'true' && secureSetting !== 'false') {
    throw new Error('SMTP_SECURE must be either true or false.');
  }

  return {
    host,
    port,
    secure: secureSetting === 'true',
    auth: { user, pass: password }
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const replacements: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    };
    return replacements[character];
  });
}

export async function sendPasswordReset(email: string, url: string): Promise<void> {
  const options = getSmtpOptions();
  if (!options) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SMTP must be configured before password-reset emails can be sent in production.');
    }
    console.log(`[Development password reset] ${url}`);
    return;
  }

  const transporter = nodemailer.createTransport(options);
  const safeUrl = escapeHtml(url);
  await transporter.sendMail({
    from: process.env.SMTP_FROM?.trim() || options.auth.user,
    to: email,
    subject: 'Reset your TengenezaHUB password',
    text: `Use this link within 30 minutes to reset your password:\n\n${url}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>Use this link within 30 minutes to reset your TengenezaHUB password:</p><p><a href="${safeUrl}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`
  });
}
