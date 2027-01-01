
'use strict';

require('dotenv').config();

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

const required = [
  'MONGODB_URI',
  'SESSION_SECRET',
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD'
];

for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing environment variable: ${key}`);
    process.exit(1);
  }
}

if (process.env.SESSION_SECRET.length < 32) {
  console.error('SESSION_SECRET must be at least 32 characters.');
  process.exit(1);
}

if (process.env.ADMIN_PASSWORD.length < 12) {
  console.error('ADMIN_PASSWORD must be at least 12 characters.');
  process.exit(1);
}

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.use(session({
  name: 'studentportal.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({
    mongoUrl: process.env.MONGODB_URI,
    collectionName: 'sessions',
    ttl: 60 * 60 * 24 * 7
  }),
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

app.use(express.static(path.join(__dirname, 'public')));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

app.use('/api', limiter);

const studentSchema = new mongoose.Schema({
  studentId: { type: String, unique: true, index: true },
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  mobile: { type: String, required: true, unique: true, trim: true },
  passwordHash: { type: String, required: true },

  course: { type: String, default: '' },
  year: { type: String, default: '' },
  section: { type: String, default: '' },

  customFields: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },

  paymentReference: { type: String, default: '' },
  paymentScreenshot: { type: String, default: '' },
  paymentStatus: {
    type: String,
    enum: ['pending', 'paid', 'rejected'],
    default: 'pending'
  },

  paymentVerifiedAt: { type: Date, default: null },
  paymentVerifiedBy: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

const Student = mongoose.model('Student', studentSchema);

const settingsSchema = new mongoose.Schema({
  key: { type: String, unique: true },
  value: { type: mongoose.Schema.Types.Mixed }
});

const Setting = mongoose.model('Setting', settingsSchema);

const defaults = {
  siteName: 'Student Registration Portal',
  tagline: 'Student Registration & Payment Portal',
  logoText: 'SR',

  primaryColor: '#4f46e5',
  accentColor: '#06b6d4',

  announcement: 'Welcome! Registration is open.',
  fee: 499,
  registrationOpen: true,
  qrImage: '',

  courses: [
    'B.Sc Nursing',
    'GNM',
    'Allied Health Sciences',
    'BPT'
  ],

  years: {
    'B.Sc Nursing': ['1st Year', '2nd Year', '3rd Year', '4th Year'],
    'GNM': ['1st Year', '2nd Year', '3rd Year'],
    'Allied Health Sciences': ['1st Year', '2nd Year', '3rd Year', '4th Year'],
    'BPT': ['1st Year', '2nd Year', '3rd Year', '4th Year']
  },

  sections: ['A', 'B'],

  formFields: [
    {
      key: 'fullName',
      label: 'Full Name',
      enabled: true,
      required: true,
      type: 'text'
    },
    {
      key: 'mobile',
      label: 'Mobile Number',
      enabled: true,
      required: true,
      type: 'tel'
    },
    {
      key: 'course',
      label: 'Course',
      enabled: true,
      required: true,
      type: 'select'
    },
    {
      key: 'year',
      label: 'Year',
      enabled: true,
      required: true,
      type: 'select'
    },
    {
      key: 'section',
      label: 'Section',
      enabled: true,
      required: true,
      type: 'select'
    }
  ],

  welcomePopup: {
    enabled: true,
    title: 'Welcome to Student Portal',
    message: 'Your payment has been verified successfully.',
    buttonText: 'Continue'
  }
};

async function getSettings() {
  const row = await Setting.findOne({ key: 'main' }).lean();

  return {
    ...defaults,
    ...(row?.value || {}),
    welcomePopup: {
      ...defaults.welcomePopup,
      ...(row?.value?.welcomePopup || {})
    }
  };
}

async function saveSettings(value) {
  await Setting.findOneAndUpdate(
    { key: 'main' },
    { $set: { value } },
    { upsert: true, new: true }
  );
}

const studentOnly = (req, res, next) => {
  if (req.session.user?.role === 'student') return next();
  return res.status(401).json({ error: 'Student login required.' });
};

const adminOnly = (req, res, next) => {
  if (req.session.user?.role === 'admin') return next();
  return res.status(403).json({ error: 'Admin access required.' });
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'image/png',
      'image/jpeg',
      'image/webp'
    ];

    if (!allowed.includes(file.mimetype)) {
      return cb(new Error('Only PNG, JPG and WEBP images are allowed.'));
    }

    cb(null, true);
  }
});

function cleanText(value, max = 100) {
  return String(value || '').trim().slice(0, max);
}

function validMobile(value) {
  return /^[6-9]\d{9}$/.test(value);
}

function cleanFields(fields) {
  if (!Array.isArray(fields)) return defaults.formFields;

  const allowed = ['fullName', 'mobile', 'course', 'year', 'section'];

  const result = fields.slice(0, 12).map((field, index) => {
    const key = allowed.includes(field.key)
      ? field.key
      : `custom_${index}`;

    return {
      key,
      label: cleanText(field.label, 60) || 'Custom field',
      enabled: field.enabled !== false,
      required: !!field.required,
      type: field.type === 'select' ? 'select' : 'text',
      options: Array.isArray(field.options)
        ? field.options.slice(0, 30).map(x => cleanText(x, 80))
        : []
    };
  });

  for (const key of ['fullName', 'mobile']) {
    if (!result.some(field => field.key === key)) {
      result.push(defaults.formFields.find(field => field.key === key));
    }
  }

  return result;
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    database: mongoose.connection.readyState === 1
      ? 'connected'
      : 'connecting'
  });
});

app.get('/api/public', async (req, res) => {
  try {
    const s = await getSettings();

    res.json({
      siteName: s.siteName,
      tagline: s.tagline,
      logoText: s.logoText,
      primaryColor: s.primaryColor,
      accentColor: s.accentColor,
      announcement: s.announcement,
      fee: s.fee,
      registrationOpen: s.registrationOpen,
      qrImage: s.qrImage,
      courses: s.courses,
      years: s.years,
      sections: s.sections,
      formFields: s.formFields,
      welcomePopup: s.welcomePopup
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load portal settings.' });
  }
});

app.post('/api/register', async (req, res) => {
  try {
    const s = await getSettings();

    if (!s.registrationOpen) {
      return res.status(403).json({
        error: 'Registration is currently closed.'
      });
    }

    const fullName = cleanText(req.body.fullName, 100);
    const mobile = String(req.body.mobile || '').replace(/\D/g, '');
    const password = String(req.body.password || '');

    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Enter your full name.' });
    }

    if (!validMobile(mobile)) {
      return res.status(400).json({
        error: 'Enter a valid 10-digit mobile number.'
      });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        error: 'Password must contain 8 to 128 characters.'
      });
    }

    if (await Student.exists({ mobile })) {
      return res.status(409).json({
        error: 'This mobile number is already registered.'
      });
    }

    const course = cleanText(req.body.course, 100);
    const year = cleanText(req.body.year, 50);
    const section = cleanText(req.body.section, 50);

    if (s.courses?.length && !s.courses.includes(course)) {
      return res.status(400).json({ error: 'Select a valid course.' });
    }

    if (s.years?.[course]?.length && !s.years[course].includes(year)) {
      return res.status(400).json({ error: 'Select a valid year.' });
    }

    if (s.sections?.length && !s.sections.includes(section)) {
      return res.status(400).json({ error: 'Select a valid section.' });
    }

    const customFields = {};
    const fields = cleanFields(s.formFields);

    for (const field of fields) {
      if (!field.enabled) continue;

      const value = cleanText(req.body[field.key], 500);

      if (field.required && !value) {
        return res.status(400).json({
          error: `${field.label} is required.`
        });
      }

      if (!['fullName', 'mobile', 'course', 'year', 'section'].includes(field.key)) {
        customFields[field.key] = value;
      }
    }

    const studentId = `ST${Date.now().toString().slice(-9)}`;

    const student = await Student.create({
      studentId,
      fullName,
      mobile,
      course,
      year,
      section,
      customFields,
      passwordHash: await bcrypt.hash(password, 12)
    });

    req.session.user = {
      role: 'student',
      id: String(student._id)
    };

    res.status(201).json({
      ok: true,
      student: {
        studentId,
        fullName,
        mobile,
        paymentStatus: 'pending'
      }
    });
  } catch (error) {
    console.error(error);

    if (error.code === 11000) {
      return res.status(409).json({
        error: 'This mobile number is already registered.'
      });
    }

    res.status(500).json({
      error: 'Registration could not be completed.'
    });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const mobile = String(req.body.mobile || '').replace(/\D/g, '');
    const student = await Student.findOne({ mobile });

    if (
      !student ||
      !(await bcrypt.compare(
        String(req.body.password || ''),
        student.passwordHash
      ))
    ) {
      return res.status(401).json({
        error: 'Incorrect mobile number or password.'
      });
    }

    req.session.user = {
      role: 'student',
      id: String(student._id)
    };

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Login failed.' });
  }
});

app.get('/api/me', studentOnly, async (req, res) => {
  try {
    const student = await Student.findById(req.session.user.id)
      .select('-passwordHash -paymentScreenshot')
      .lean();

    if (!student) {
      return res.status(404).json({ error: 'Student not found.' });
    }

    const s = await getSettings();

    res.json({
      student,
      welcomePopup: s.welcomePopup
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load student account.' });
  }
});

app.post(
  '/api/payment-reference',
  studentOnly,
  upload.single('screenshot'),
  async (req, res) => {
    try {
      const reference = cleanText(req.body.reference, 80);

      if (reference.length < 5) {
        return res.status(400).json({
          error: 'Enter a valid transaction reference.'
        });
      }

      if (!req.file) {
        return res.status(400).json({
          error: 'Please upload your payment screenshot.'
        });
      }

      const student = await Student.findById(req.session.user.id);

      if (!student) {
        return res.status(404).json({ error: 'Student not found.' });
      }

      if (student.paymentStatus === 'paid') {
        return res.status(400).json({
          error: 'Your payment has already been approved.'
        });
      }

      student.paymentReference = reference;
      student.paymentScreenshot =
        `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;

      student.paymentStatus = 'pending';
      student.paymentVerifiedAt = null;
      student.paymentVerifiedBy = '';

      await student.save();

      res.json({
        ok: true,
        message: 'Payment details submitted. Admin verification is pending.'
      });
    } catch (error) {
      console.error(error);
      res.status(500).json({
        error: 'Payment details could not be submitted.'
      });
    }
  }
);

// =====================================
// FORGOT PASSWORD - REAL SMS OTP
// MSG91 OTP API
// =====================================

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

const verifyOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

app.post('/api/password/forgot/send', otpLimiter, async (req, res) => {
  try {
    const mobile = String(req.body.mobile || '').replace(/\D/g, '');

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      return res.status(400).json({
        error: 'Enter a valid 10-digit mobile number.'
      });
    }

    const student = await Student.findOne({ mobile });

    // Do not reveal whether a mobile number is registered.
    if (!student) {
      return res.json({
        ok: true,
        message: 'If this number is registered, an OTP will be sent.'
      });
    }

    if (!process.env.MSG91_AUTHKEY || !process.env.MSG91_TEMPLATE_ID) {
      return res.status(503).json({
        error: 'OTP service is not configured yet.'
      });
    }

    const params = new URLSearchParams({
      template_id: process.env.MSG91_TEMPLATE_ID,
      mobile: '91' + mobile,
      otp_length: '6',
      otp_expiry: '5'
    });

    const response = await fetch(
      `https://control.msg91.com/api/v5/otp?${params}`,
      {
        method: 'POST',
        headers: {
          authkey: process.env.MSG91_AUTHKEY,
          'content-type': 'application/json'
        },
        body: JSON.stringify({})
      }
    );

    const result = await response.json();

    if (!response.ok || result.type !== 'success') {
      console.error('MSG91 send OTP failed:', result);
      return res.status(502).json({
        error: 'OTP could not be sent. Please try again later.'
      });
    }

    req.session.passwordReset = {
      mobile,
      verified: false,
      sentAt: Date.now()
    };

    req.session.save(err => {
      if (err) {
        return res.status(500).json({
          error: 'Could not start password reset.'
        });
      }

      res.json({
        ok: true,
        message: 'OTP sent. Please check your registered mobile.'
      });
    });

  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({
      error: 'Could not send OTP.'
    });
  }
});

app.post(
  '/api/password/forgot/verify',
  verifyOtpLimiter,
  async (req, res) => {
    try {
      const challenge = req.session.passwordReset;
      const otp = String(req.body.otp || '').trim();

      if (
        !challenge ||
        Date.now() - challenge.sentAt > 5 * 60 * 1000
      ) {
        return res.status(400).json({
          error: 'OTP session expired. Please request a new OTP.'
        });
      }

      if (!/^\d{6}$/.test(otp)) {
        return res.status(400).json({
          error: 'Enter the 6-digit OTP.'
        });
      }

      const params = new URLSearchParams({
        otp,
        mobile: '91' + challenge.mobile
      });

      const response = await fetch(
        `https://control.msg91.com/api/v5/otp/verify?${params}`,
        {
          method: 'GET',
          headers: {
            authkey: process.env.MSG91_AUTHKEY
          }
        }
      );

      const result = await response.json();

      if (!response.ok || result.type !== 'success') {
        return res.status(400).json({
          error: 'Incorrect or expired OTP.'
        });
      }

      challenge.verified = true;
      challenge.verifiedAt = Date.now();

      req.session.passwordReset = challenge;

      req.session.save(err => {
        if (err) {
          return res.status(500).json({
            error: 'Could not save OTP verification.'
          });
        }

        res.json({
          ok: true,
          message: 'Mobile number verified successfully.'
        });
      });

    } catch (error) {
      console.error('Verify OTP error:', error);
      res.status(500).json({
        error: 'OTP verification failed.'
      });
    }
  }
);

app.post('/api/password/forgot/reset', async (req, res) => {
  try {
    const challenge = req.session.passwordReset;
    const password = String(req.body.password || '');

    if (
      !challenge ||
      !challenge.verified ||
      Date.now() - challenge.verifiedAt > 10 * 60 * 1000
    ) {
      return res.status(403).json({
        error: 'Please verify a new OTP before resetting password.'
      });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        error: 'Password must contain 8 to 128 characters.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const student = await Student.findOneAndUpdate(
      { mobile: challenge.mobile },
      { $set: { passwordHash } },
      { new: true }
    );

    if (!student) {
      return res.status(404).json({
        error: 'Student account not found.'
      });
    }

    delete req.session.passwordReset;

    req.session.save(err => {
      if (err) {
        return res.status(500).json({
          error: 'Password updated, but session cleanup failed. Please login.'
        });
      }

      res.json({
        ok: true,
        message: 'Password updated successfully. Please login.'
      });
    });

  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({
      error: 'Could not update password.'
    });
  }
});


app.post('/api/admin/login', async (req, res) => {
  const email = cleanText(req.body.email, 200).toLowerCase();
  const password = String(req.body.password || '');

  if (
    email !== process.env.ADMIN_EMAIL.toLowerCase() ||
    password !== process.env.ADMIN_PASSWORD
  ) {
    return res.status(401).json({
      error: 'Invalid admin credentials.'
    });
  }

  req.session.user = { role: 'admin' };
  res.json({ ok: true });
});

app.get('/api/admin/settings', adminOnly, async (req, res) => {
  res.json({ settings: await getSettings() });
});

app.put('/api/admin/settings', adminOnly, async (req, res) => {
  try {
    const old = await getSettings();
    const b = req.body || {};
    const next = { ...old };

    for (const key of [
      'siteName',
      'tagline',
      'logoText',
      'announcement',
      'primaryColor',
      'accentColor'
    ]) {
      if (typeof b[key] === 'string') {
        next[key] = cleanText(
          b[key],
          key === 'announcement' ? 500 : 100
        );
      }
    }

    if (
      Number.isFinite(Number(b.fee)) &&
      Number(b.fee) >= 0 &&
      Number(b.fee) <= 1000000
    ) {
      next.fee = Number(b.fee);
    }

    if (typeof b.registrationOpen === 'boolean') {
      next.registrationOpen = b.registrationOpen;
    }

    if (Array.isArray(b.courses)) {
      next.courses = b.courses
        .slice(0, 30)
        .map(x => cleanText(x, 100))
        .filter(Boolean);
    }

    if (b.years && typeof b.years === 'object') {
      next.years = {};

      for (const course of next.courses) {
        next.years[course] = Array.isArray(b.years[course])
          ? b.years[course].slice(0, 10).map(x => cleanText(x, 50)).filter(Boolean)
          : [];
      }
    }

    if (Array.isArray(b.sections)) {
      next.sections = b.sections
        .slice(0, 30)
        .map(x => cleanText(x, 50))
        .filter(Boolean);
    }

    if (Array.isArray(b.formFields)) {
      next.formFields = cleanFields(b.formFields);
    }

    if (b.welcomePopup && typeof b.welcomePopup === 'object') {
      next.welcomePopup = {
        enabled: b.welcomePopup.enabled !== false,
        title: cleanText(b.welcomePopup.title, 120),
        message: cleanText(b.welcomePopup.message, 500),
        buttonText: cleanText(b.welcomePopup.buttonText, 50)
      };
    }

    await saveSettings(next);

    res.json({ ok: true, settings: next });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: 'Settings could not be saved.'
    });
  }
});

app.post(
  '/api/admin/qr',
  adminOnly,
  upload.single('qr'),
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        error: 'Upload a PNG, JPG or WEBP image up to 2 MB.'
      });
    }

    const s = await getSettings();

    s.qrImage =
      `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;

    await saveSettings(s);

    res.json({ ok: true });
  }
);

app.get('/api/admin/students', adminOnly, async (req, res) => {
  try {
    const rows = await Student.find()
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    res.json({ students: rows });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not load student records.' });
  }
});

app.get('/api/admin/students/:id/screenshot', adminOnly, async (req, res) => {
  try {
    const student = await Student.findById(req.params.id)
      .select('paymentScreenshot');

    if (!student || !student.paymentScreenshot) {
      return res.status(404).json({
        error: 'Payment screenshot not found.'
      });
    }

    res.json({ screenshot: student.paymentScreenshot });
  } catch (error) {
    res.status(500).json({ error: 'Could not load screenshot.' });
  }
});

app.patch('/api/admin/students/:id/status', adminOnly, async (req, res) => {
  try {
    const status = req.body.status;

    if (!['pending', 'paid', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const student = await Student.findById(req.params.id);

    if (!student) {
      return res.status(404).json({ error: 'Student not found.' });
    }

    if (status === 'paid') {
      if (!student.paymentReference || !student.paymentScreenshot) {
        return res.status(400).json({
          error: 'UTR and payment screenshot are required before approval.'
        });
      }

      student.paymentVerifiedAt = new Date();
      student.paymentVerifiedBy = process.env.ADMIN_EMAIL;
    } else {
      student.paymentVerifiedAt = null;
      student.paymentVerifiedBy = '';
    }

    student.paymentStatus = status;
    await student.save();

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not update payment status.' });
  }
});

app.delete('/api/admin/students/:id', adminOnly, async (req, res) => {
  try {
    await Student.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Could not delete student.' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

mongoose.connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('MongoDB connected');

    app.listen(PORT, () => {
      console.log(`Portal listening on ${PORT}`);
    });
  })
  .catch(error => {
    console.error('MongoDB connection failed:', error.message);
    process.exit(1);
  });
