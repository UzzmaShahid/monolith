const env = process.env;
const prod = env.NODE_ENV === 'production';

function secret(name) {
  const v = env[name];
  if (prod && (!v || v.startsWith('change-me') || v.length < 32)) {
    throw new Error(`${name} must be a random string of 32 or more characters in production`);
  }
  return v || `dev-only-${name}`;
}

export const config = {
  prod,
  port: Number(env.PORT || 4000),
  mongoUrl: env.MONGO_URL || 'mongodb://127.0.0.1:27017/monolith',
  origins: (env.WEB_ORIGIN || 'http://localhost:3000').split(',').map((s) => s.trim().replace(/\/$/, '')),
  jwtSecret: secret('JWT_SECRET'),
  auditSecret: secret('AUDIT_SECRET'),
  demo: env.DEMO_MODE === 'true',
  gmailUser: (env.GMAIL_USER || '').trim(),
  gmailPassword: (env.GMAIL_APP_PASSWORD || '').replace(/\s/g, ''), // Google shows it with spaces
  smtpUrl: (env.SMTP_URL || '').trim(),
  mailFrom: env.MAIL_FROM || `Monolith <${(env.GMAIL_USER || 'no-reply@example.com').trim()}>`,
};

// Limits are null when a plan has none.
export const PLANS = {
  site: { name: 'Site', price: 9000, projects: 1, staff: 5, storageGb: 10 },
  firm: { name: 'Firm', price: 24000, projects: 5, staff: 20, storageGb: 50 },
  group: { name: 'Group', price: 60000, projects: null, staff: null, storageGb: 500 },
};
export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 7;
export const STAFF = ['owner', 'manager', 'engineer']; // the only roles that use a paid seat
