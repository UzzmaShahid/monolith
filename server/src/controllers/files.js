import mongoose from 'mongoose';
import { File, Project } from '../models/work.js';
import { bad, notFound } from '../errors.js';
import { assertRoom } from '../services/billing.js';
import { projectScope } from '../middleware/index.js';

const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'uploads' });

// Look at the first bytes, not at the name: a program renamed to photo.jpg is refused.
export function sniff(b) {
  if (b.length > 12) {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
    if (b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  }
  return null;
}

export async function saveFile(user, name, buffer) {
  const type = sniff(buffer);
  if (!type) throw bad('Use a JPG, PNG, WebP or PDF file', 'FILE_TYPE');
  const up = bucket().openUploadStream(String(name || 'file').slice(0, 120), { metadata: { company: user.company } });
  await new Promise((ok, no) => { up.on('finish', ok); up.on('error', no); up.end(buffer); });
  return File.create({ company: user.company, by: user._id, name: String(name || 'file').slice(0, 120), type, size: buffer.length, blob: up.id });
}

export async function upload(req, res) {
  if (!req.file) throw bad('Choose a file');
  await assertRoom(req.company, 'storage', req.file.size);
  const f = await saveFile(req.user, Buffer.from(req.file.originalname, 'latin1').toString('utf8'), req.file.buffer);
  res.status(201).json({ file: { id: f._id, name: f.name, type: f.type } });
}

/* Ties uploads to a project. People can only attach files they uploaded themselves. */
export async function attach(ids, user, project, { shared = false, office = false, imagesOnly = true } = {}) {
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  if (!unique.length) return;
  const files = await File.find({ _id: { $in: unique }, company: user.company, by: user._id, $or: [{ project: null }, { project }] }).lean();
  if (files.length !== unique.length) throw bad('Upload the photo again');
  if (imagesOnly && files.some((f) => !f.type.startsWith('image/'))) throw bad('Use a photo here', 'FILE_TYPE');
  await File.updateMany({ _id: { $in: unique } }, { project, ...(shared ? { shared: true } : {}), ...(office ? { office: true } : {}) });
}
export async function eraseFile(id) {
  const f = await File.findOneAndDelete({ _id: id });
  if (f) await bucket().delete(f.blob).catch(() => {}); // the space in the plan is free again
}

export async function readFile(req, res) {
  const f = await File.findOne({ _id: req.params.id, company: req.user.company }).lean();
  if (!f) throw notFound();
  const own = f.by.equals(req.user._id);
  if (!own) {
    const inProject = f.project && (await Project.exists({ _id: f.project, ...projectScope(req.user) }));
    const staff = ['owner', 'manager', 'engineer'].includes(req.user.role);
    if (!inProject || (!staff && !f.shared) || (f.office && req.user.role === 'engineer')) throw notFound();
  }
  res.set({ 'Content-Type': f.type, 'Content-Length': String(f.size), 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': `${f.type === 'application/pdf' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}` });
  bucket().openDownloadStream(f.blob).on('error', () => res.destroy()).pipe(res);
}
