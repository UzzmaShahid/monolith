import nodemailer from 'nodemailer';
import { config } from '../config.js';
const transport = config.gmailUser && config.gmailPassword ? nodemailer.createTransport({ service: 'gmail', auth: { user: config.gmailUser, pass: config.gmailPassword } })
  : config.smtpUrl ? nodemailer.createTransport(config.smtpUrl) : null;
export const mailReady = Boolean(transport);
export async function sendMail(to, subject, text) {
  if (!transport) {
    if (process.env.NODE_ENV !== 'test') console.log(`\n[email not set up] to ${to}: ${subject}\n${text}\n`);
    return false;
  }
  try { await transport.sendMail({ from: config.mailFrom, to, subject, text }); return true; }
  catch (e) { console.error('Email failed:', e.message); return false; }
}
