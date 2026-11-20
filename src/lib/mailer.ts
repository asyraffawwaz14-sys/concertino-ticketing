import nodemailer, { type Transporter } from "nodemailer";
import type { Attachment } from "nodemailer/lib/mailer";

// Server-only SMTP sender (Hostinger mail). Without SMTP_PASS the app keeps working; emails are skipped.
export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transporter: Transporter | null = null;

function getTransporter() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT ?? 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

export async function sendMail(input: { to: string; subject: string; html: string; text: string; attachments?: Attachment[] }) {
  if (!mailConfigured()) {
    console.warn("mail skipped (SMTP not configured):", input.subject, "→", input.to);
    return false;
  }
  await getTransporter().sendMail({
    from: process.env.MAIL_FROM ?? `Concertino Jakarta <${process.env.SMTP_USER}>`,
    ...input,
  });
  return true;
}
