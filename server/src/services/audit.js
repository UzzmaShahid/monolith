import crypto from 'node:crypto';
import { Audit } from '../models/work.js';
import { Company } from '../models/people.js';
import { config } from '../config.js';

/*
  Every record carries a signature of itself plus the signature before it, like links in a chain.
  Editing, removing or reordering a record in the database breaks every link after it,
  and nobody can re-sign the chain without the server's secret.
*/
export function sign(r) {
  const body = JSON.stringify([String(r.company), r.seq, String(r.actor || ''), r.actorName, r.action, r.text, String(r.project || ''), r.link || '', new Date(r.at).toISOString(), r.prevHash]);
  return crypto.createHmac('sha256', config.auditSecret).update(body).digest('hex');
}

export async function record(user, action, text, { project, link, company, at } = {}) {
  const companyId = company || user.company;
  for (let i = 0; i < 25; i++) {
    const last = await Audit.findOne({ company: companyId }).sort({ seq: -1 }).lean();
    const r = {
      company: companyId, seq: (last?.seq || 0) + 1, actor: user?._id, actorName: user?.name || 'Monolith',
      action, text, project, link, at: at || new Date(), prevHash: last?.hash || '',
    };
    r.hash = sign(r);
    try {
      const saved = await Audit.create(r);
      await Company.updateOne({ _id: companyId, auditSeq: { $lt: r.seq } }, { auditSeq: r.seq, auditHash: r.hash });
      return saved;
    } catch (e) {
      if (e.code !== 11000) throw e; // someone else wrote this number first, take the next one
      await new Promise((ok) => setTimeout(ok, 5 + Math.random() * 20));
    }
  }
  throw new Error('Could not write the audit history');
}

export async function verify(companyId) {
  let prev = '', seq = 0;
  for await (const r of Audit.find({ company: companyId }).sort({ seq: 1 }).lean().cursor()) {
    seq += 1;
    if (r.seq !== seq || r.prevHash !== prev || r.hash !== sign(r)) return { ok: false, brokenAt: seq, checked: seq - 1 };
    prev = r.hash;
  }
  const company = await Company.findById(companyId).lean();
  if (company.auditSeq > seq) return { ok: false, brokenAt: seq + 1, checked: seq };
  return { ok: true, checked: seq };
}
