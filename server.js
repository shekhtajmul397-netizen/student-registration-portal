'use strict';
require('dotenv').config?.();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 10000;
const required = ['MONGODB_URI','SESSION_SECRET','ADMIN_EMAIL','ADMIN_PASSWORD'];
for (const key of required) if (!process.env[key]) { console.error(`Missing environment variable: ${key}`); process.exit(1); }
if (process.env.SESSION_SECRET.length < 32) { console.error('SESSION_SECRET must be at least 32 characters.'); process.exit(1); }
if (process.env.ADMIN_PASSWORD.length < 12) { console.error('ADMIN_PASSWORD must be at least 12 characters.'); process.exit(1); }

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(session({
  name: 'studentportal.sid', secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false,
  store: MongoStore.create({ mongoUrl: process.env.MONGODB_URI, collectionName: 'sessions', ttl: 60 * 60 * 24 * 7 }),
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api', limiter);

const studentSchema = new mongoose.Schema({
  studentId: { type: String, unique: true, index: true }, fullName: { type: String, required: true, trim: true, maxlength: 100 },
  mobile: { type: String, required: true, unique: true, trim: true }, passwordHash: { type: String, required: true },
  paymentReference: { type: String, default: '' }, paymentStatus: { type: String, enum: ['pending','paid','rejected'], default: 'pending' },
  createdAt: { type: Date, default: Date.now }
});
const Student = mongoose.model('Student', studentSchema);
const settingsSchema = new mongoose.Schema({ key: { type: String, unique: true }, value: { type: mongoose.Schema.Types.Mixed } });
const Setting = mongoose.model('Setting', settingsSchema);
const defaults = {
  siteName: 'Student Registration Portal', tagline: 'Student Registration & Payment Portal', logoText: 'SR',
  primaryColor: '#4f46e5', accentColor: '#06b6d4', announcement: 'Welcome! Registration is open.',
  fee: 499, registrationOpen: true, qrImage: '', formFields: [
    { key: 'fullName', label: 'Full Name', enabled: true, required: true },
    { key: 'mobile', label: 'Mobile Number', enabled: true, required: true }
  ]
};
async function getSettings() {
  const row = await Setting.findOne({ key: 'main' }).lean();
  return { ...defaults, ...(row?.value || {}) };
}
async function saveSettings(value) {
  await Setting.findOneAndUpdate({ key: 'main' }, { $set: { value } }, { upsert: true, new: true });
}
const studentOnly = (req,res,next) => req.session.user?.role === 'student' ? next() : res.status(401).json({ error: 'Student login required.' });
const adminOnly = (req,res,next) => req.session.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required.' });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 }, fileFilter: (req,file,cb) => cb(null, ['image/png','image/jpeg','image/webp'].includes(file.mimetype)) });

app.get('/api/health', (req,res) => res.json({ ok: true, database: mongoose.connection.readyState === 1 ? 'connected' : 'connecting' }));
app.get('/api/public', async (req,res) => { const s = await getSettings(); res.json({ siteName:s.siteName, tagline:s.tagline, logoText:s.logoText, primaryColor:s.primaryColor, accentColor:s.accentColor, announcement:s.announcement, fee:s.fee, registrationOpen:s.registrationOpen, qrImage:s.qrImage, formFields:s.formFields }); });
app.post('/api/register', async (req,res) => {
  try {
    const s = await getSettings(); if (!s.registrationOpen) return res.status(403).json({ error:'Registration is currently closed.' });
    const fullName = String(req.body.fullName || '').trim(); const mobile = String(req.body.mobile || '').replace(/\D/g,''); const password = String(req.body.password || '');
    if (fullName.length < 2 || mobile.length !== 10 || password.length < 8) return res.status(400).json({ error:'Enter a name, 10-digit mobile number and password of at least 8 characters.' });
    if (await Student.exists({ mobile })) return res.status(409).json({ error:'This mobile number is already registered.' });
    const studentId = `ST${Date.now().toString().slice(-9)}`;
    const student = await Student.create({ studentId, fullName, mobile, passwordHash: await bcrypt.hash(password, 12) });
    req.session.user = { role:'student', id:String(student._id) };
    res.status(201).json({ ok:true, student:{ studentId, fullName, mobile, paymentStatus:student.paymentStatus } });
  } catch(e) { console.error(e); res.status(500).json({ error:'Registration could not be completed.' }); }
});
app.post('/api/login', async (req,res) => {
  try { const mobile = String(req.body.mobile || '').replace(/\D/g,''); const student = await Student.findOne({ mobile });
    if (!student || !(await bcrypt.compare(String(req.body.password || ''), student.passwordHash))) return res.status(401).json({ error:'Incorrect mobile number or password.' });
    req.session.user = { role:'student', id:String(student._id) }; res.json({ ok:true });
  } catch(e) { console.error(e); res.status(500).json({ error:'Login failed.' }); }
});
app.get('/api/me', studentOnly, async (req,res) => { const s = await Student.findById(req.session.user.id).select('-passwordHash').lean(); if (!s) return res.status(404).json({error:'Student not found.'}); res.json({ student:s }); });
app.post('/api/payment-reference', studentOnly, async (req,res) => { const reference = String(req.body.reference || '').trim().slice(0,80); if (reference.length < 5) return res.status(400).json({error:'Enter a valid transaction reference.'}); await Student.findByIdAndUpdate(req.session.user.id,{paymentReference:reference,paymentStatus:'pending'}); res.json({ok:true,message:'Reference submitted for admin review. This does not confirm payment.'}); });
app.post('/api/admin/login', async (req,res) => { const email = String(req.body.email || '').trim().toLowerCase(); const password = String(req.body.password || ''); if (email !== process.env.ADMIN_EMAIL.toLowerCase() || password !== process.env.ADMIN_PASSWORD) return res.status(401).json({error:'Invalid admin credentials.'}); req.session.user = {role:'admin'}; res.json({ok:true}); });
app.get('/api/admin/settings', adminOnly, async (req,res) => res.json({ settings: await getSettings() }));
app.put('/api/admin/settings', adminOnly, async (req,res) => {
  const old = await getSettings(); const b = req.body || {}; const next = { ...old };
  for (const key of ['siteName','tagline','logoText','announcement','primaryColor','accentColor']) if (typeof b[key] === 'string') next[key] = b[key].trim().slice(0, key === 'announcement' ? 500 : 100);
  if (Number.isFinite(Number(b.fee)) && Number(b.fee) >= 0 && Number(b.fee) <= 1000000) next.fee = Number(b.fee);
  if (typeof b.registrationOpen === 'boolean') next.registrationOpen = b.registrationOpen;
  if (Array.isArray(b.formFields)) next.formFields = b.formFields.slice(0,12).map((f,i)=>({key: ['fullName','mobile'][i] || `custom${i}`, label:String(f.label||'').slice(0,60), enabled:!!f.enabled, required:!!f.required}));
  await saveSettings(next); res.json({ok:true,settings:next});
});
app.post('/api/admin/qr', adminOnly, upload.single('qr'), async (req,res) => { if (!req.file) return res.status(400).json({error:'Upload a PNG, JPG or WEBP image up to 2 MB.'}); const s=await getSettings(); s.qrImage=`data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`; await saveSettings(s); res.json({ok:true}); });
app.get('/api/admin/students', adminOnly, async (req,res) => { const rows=await Student.find().select('-passwordHash').sort({createdAt:-1}).limit(500).lean(); res.json({students:rows}); });
app.patch('/api/admin/students/:id/status', adminOnly, async (req,res) => { const status=req.body.status; if (!['pending','paid','rejected'].includes(status)) return res.status(400).json({error:'Invalid status.'}); const row=await Student.findByIdAndUpdate(req.params.id,{paymentStatus:status},{new:true}).select('-passwordHash'); if (!row) return res.status(404).json({error:'Student not found.'}); res.json({ok:true}); });
app.delete('/api/admin/students/:id', adminOnly, async (req,res) => { await Student.findByIdAndDelete(req.params.id); res.json({ok:true}); });
app.post('/api/logout', (req,res) => req.session.destroy(()=>res.json({ok:true})));
app.get('*', (req,res) => res.sendFile(path.join(__dirname,'public','index.html')));

mongoose.connect(process.env.MONGODB_URI).then(()=>{ console.log('MongoDB connected'); app.listen(PORT,()=>console.log(`Portal listening on ${PORT}`)); }).catch(e=>{ console.error('MongoDB connection failed:',e.message); process.exit(1); });
