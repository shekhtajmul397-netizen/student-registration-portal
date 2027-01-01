
'use strict';

const $ = (selector) => document.querySelector(selector);

let publicSettings = null;
let customFieldDraft = [];

const api = async (url, options = {}) => {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options
  });

  let data = {};
  try {
    data = await response.json();
  } catch {}

  if (!response.ok) {
    throw new Error(data.error || 'Request failed');
  }

  return data;
};

const json = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

function message(element, text, error = false) {
  if (!element) return;
  element.textContent = text;
  element.style.color = error ? '#b42318' : '#067647';
}

function showPanel(id) {
  ['authPanel', 'studentPanel', 'adminPanel'].forEach(x => {
    const element = $('#' + x);
    if (element) element.classList.toggle('hidden', x !== id);
  });
}

function setTab(tab) {
  document.querySelectorAll('.tab').forEach(button => {
    button.classList.toggle('active', button.dataset.tab === tab);
  });

  ['registerForm', 'loginForm', 'adminForm'].forEach((id, i) => {
    const element = $('#' + id);
    if (element) {
      element.classList.toggle(
        'hidden',
        ['register', 'login', 'admin'][i] !== tab
      );
    }
  });

  $('#forgotPasswordForm')?.classList.add('hidden');
  if ($('#authMessage')) $('#authMessage').textContent = '';
}

document.querySelectorAll('.tab').forEach(button => {
  button.addEventListener('click', () => setTab(button.dataset.tab));
});

function addLabelInput(container, label, name, required, type = 'text', placeholder = '') {
  const wrapper = document.createElement('label');
  wrapper.textContent = label;

  const input = document.createElement('input');
  input.name = name;
  input.type = type;
  input.required = !!required;
  input.placeholder = placeholder;

  if (name === 'mobile') {
    input.inputMode = 'numeric';
    input.maxLength = 10;
  }

  wrapper.append(input);
  container.append(wrapper);
}

function addSelect(container, label, name, options, required = true) {
  const wrapper = document.createElement('label');
  wrapper.textContent = label;

  const select = document.createElement('select');
  select.name = name;
  select.required = required;

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = `Select ${label}`;
  select.append(placeholder);

  options.forEach(value => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.append(option);
  });

  wrapper.append(select);
  container.append(wrapper);
  return select;
}

function renderRegistrationFields(settings) {
  const container = $('#registrationFields');
  container.replaceChildren();

  const fields = settings.formFields || [];
  const name = fields.find(field => field.key === 'fullName');
  const mobile = fields.find(field => field.key === 'mobile');

  if (!name || name.enabled !== false) {
    addLabelInput(
      container,
      name?.label || 'Full Name',
      'fullName',
      name?.required !== false,
      'text',
      'Enter your full name'
    );
  }

  if (!mobile || mobile.enabled !== false) {
    addLabelInput(
      container,
      mobile?.label || 'Mobile Number',
      'mobile',
      mobile?.required !== false,
      'tel',
      '10-digit mobile number'
    );
  }

  addSelect(container, 'Course', 'course', settings.courses || [], true);

  const yearSelect = addSelect(container, 'Year', 'year', [], true);

  addSelect(container, 'Section', 'section', settings.sections || [], true);

  const courseSelect = container.querySelector('[name="course"]');

  courseSelect.addEventListener('change', () => {
    yearSelect.replaceChildren();

    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'Select Year';
    yearSelect.append(empty);

    (settings.yearsByCourse?.[courseSelect.value] || []).forEach(year => {
      const option = document.createElement('option');
      option.value = year;
      option.textContent = year;
      yearSelect.append(option);
    });
  });

  (settings.customFields || [])
    .filter(field => field.enabled)
    .forEach(field => {
      addLabelInput(
        container,
        field.label,
        `custom_${field.key}`,
        field.required,
        field.type || 'text'
      );
    });
}

async function loadPublic() {
  const settings = await api('/api/public');
  publicSettings = settings;

  document.title = settings.siteName;
  $('#brandName').textContent = settings.siteName;
  $('#heroName').textContent = settings.siteName;
  $('#tagline').textContent = settings.tagline;
  $('#logo').textContent = settings.logoText || 'SR';
  $('#announcement').textContent = settings.announcement || '';

  document.documentElement.style.setProperty(
    '--primary',
    settings.primaryColor || '#4f46e5'
  );

  document.documentElement.style.setProperty(
    '--accent',
    settings.accentColor || '#06b6d4'
  );

  $('#feeAmount').textContent = '₹' + settings.fee;

  $('#statusPill').textContent = settings.registrationOpen
    ? 'Registration Open'
    : 'Registration Closed';

  $('#statusPill').classList.toggle('closed', !settings.registrationOpen);

  const submit = $('#registerForm button.primary');
  if (submit) submit.disabled = !settings.registrationOpen;

  $('#qrWrap').classList.toggle('hidden', !settings.qrImage);

  if (settings.qrImage) {
    $('#qrImage').src = settings.qrImage;
  }

  renderRegistrationFields(settings);
}

$('#registerForm').addEventListener('submit', async event => {
  event.preventDefault();

  const formData = new FormData(event.currentTarget);
  const payload = Object.fromEntries(formData);

  payload.customFields = {};

  (publicSettings?.customFields || []).forEach(field => {
    payload.customFields[field.key] =
      formData.get(`custom_custom_${field.key}`) ||
      formData.get(`custom_${field.key}`) ||
      '';
  });

  try {
    await api('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    await loadStudent();
  } catch (error) {
    message($('#authMessage'), error.message, true);
  }
});

$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();

  try {
    await api(
      '/api/login',
      json(Object.fromEntries(new FormData(event.currentTarget)))
    );

    await loadStudent();
  } catch (error) {
    message($('#authMessage'), error.message, true);
  }
});

$('#adminForm').addEventListener('submit', async event => {
  event.preventDefault();

  try {
    await api(
      '/api/admin/login',
      json(Object.fromEntries(new FormData(event.currentTarget)))
    );

    await loadAdmin();
  } catch (error) {
    message($('#authMessage'), error.message, true);
  }
});

function showWelcomePopup(settings) {
  const popup = settings?.welcomePopup;
  if (!popup?.enabled) return;

  $('#popupTitle').textContent =
    popup.title || settings.siteName || 'Welcome';

  $('#popupMessage').textContent =
    popup.message || 'Welcome to the portal.';

  $('#welcomeModal').classList.remove('hidden');
}

$('#closeWelcome').addEventListener('click', () => {
  $('#welcomeModal').classList.add('hidden');
});

async function loadStudent() {
  const { student } = await api('/api/me');

  showPanel('studentPanel');

  $('#studentWelcome').textContent = 'Welcome, ' + student.fullName + '!';
  $('#studentId').textContent = 'Student ID: ' + student.studentId;

  $('#paymentState').textContent =
    'Payment status: ' + student.paymentStatus.toUpperCase();

  const details = $('#studentDetails');
  details.replaceChildren();

  [student.course, student.year, student.section]
    .filter(Boolean)
    .forEach(value => {
      const span = document.createElement('span');
      span.textContent = value;
      details.append(span);
    });

  $('#paymentForm').classList.toggle(
    'hidden',
    student.paymentStatus === 'paid'
  );

  if (student.paymentReference) {
    $('#paymentForm [name="reference"]').value =
      student.paymentReference;
  }

  if (student.paymentStatus === 'paid') {
    showWelcomePopup(publicSettings || await api('/api/public'));
  }
}

$('#paymentForm').addEventListener('submit', async event => {
  event.preventDefault();

  const formData = new FormData(event.currentTarget);

  try {
    const response = await api('/api/payment-reference', {
      method: 'POST',
      body: formData
    });

    message($('#paymentState'), response.message);
    await loadStudent();
  } catch (error) {
    message($('#paymentState'), error.message, true);
  }
});

function parseLines(value) {
  return value.split('\n').map(line => line.trim()).filter(Boolean);
}

function renderCustomFieldEditor(fields) {
  const container = $('#customFieldsEditor');
  container.replaceChildren();

  fields.forEach((field, index) => {
    const card = document.createElement('div');
    card.className = 'field-editor';

    const label = document.createElement('label');
    label.textContent = 'Field label';

    const input = document.createElement('input');
    input.value = field.label || '';
    input.maxLength = 60;
    input.dataset.fieldLabel = index;
    label.append(input);

    const row = document.createElement('div');
    row.className = 'two';

    const typeLabel = document.createElement('label');
    typeLabel.textContent = 'Field type';

    const select = document.createElement('select');
    select.dataset.fieldType = index;

    [['text', 'Text'], ['number', 'Number'], ['date', 'Date']]
      .forEach(([value, textValue]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = textValue;
        select.append(option);
      });

    select.value = field.type || 'text';
    typeLabel.append(select);

    const enabledLabel = document.createElement('label');
    enabledLabel.className = 'check';

    const enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.checked = field.enabled !== false;
    enabled.dataset.fieldEnabled = index;

    enabledLabel.append(enabled, document.createTextNode('Enabled'));

    const requiredLabel = document.createElement('label');
    requiredLabel.className = 'check';

    const required = document.createElement('input');
    required.type = 'checkbox';
    required.checked = !!field.required;
    required.dataset.fieldRequired = index;

    requiredLabel.append(required, document.createTextNode('Required'));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary danger';
    remove.textContent = 'Remove field';

    remove.addEventListener('click', () => {
      customFieldDraft.splice(index, 1);
      renderCustomFieldEditor(customFieldDraft);
    });

    row.append(typeLabel, enabledLabel, requiredLabel);
    card.append(label, row, remove);
    container.append(card);
  });
}

$('#addCustomField').addEventListener('click', () => {
  if (customFieldDraft.length >= 10) {
    return message($('#adminMessage'), 'Maximum 10 custom fields.', true);
  }

  customFieldDraft.push({
    label: `Custom field ${customFieldDraft.length + 1}`,
    type: 'text',
    enabled: true,
    required: false
  });

  renderCustomFieldEditor(customFieldDraft);
});

function readCustomFieldEditor() {
  return customFieldDraft.map((field, index) => ({
    label: $(`[data-field-label="${index}"]`)?.value || field.label,
    type: $(`[data-field-type="${index}"]`)?.value || 'text',
    enabled: $(`[data-field-enabled="${index}"]`)?.checked ?? true,
    required: $(`[data-field-required="${index}"]`)?.checked ?? false
  }));
}

async function loadAdmin() {
  showPanel('adminPanel');

  const { settings } = await api('/api/admin/settings');
  const form = $('#settingsForm');

  for (const key of [
    'siteName',
    'tagline',
    'logoText',
    'announcement',
    'primaryColor',
    'accentColor',
    'fee'
  ]) {
    form.elements[key].value = settings[key] ?? '';
  }

  form.elements.registrationOpen.checked = !!settings.registrationOpen;

  form.elements.courses.value =
    (settings.courses || []).join('\n');

  form.elements.yearsByCourse.value =
    Object.entries(settings.yearsByCourse || {})
      .map(([course, years]) => `${course} | ${years.join(', ')}`)
      .join('\n');

  form.elements.sections.value =
    (settings.sections || []).join(', ');

  form.elements.welcomeEnabled.checked =
    settings.welcomePopup?.enabled !== false;

  form.elements.welcomeTitle.value =
    settings.welcomePopup?.title || '';

  form.elements.welcomeMessage.value =
    settings.welcomePopup?.message || '';

  customFieldDraft = (settings.customFields || [])
    .map(field => ({ ...field }));

  renderCustomFieldEditor(customFieldDraft);

  await loadStudents();
}

$('#settingsForm').addEventListener('submit', async event => {
  event.preventDefault();

  const form = event.currentTarget;
  const courses = parseLines(form.elements.courses.value);
  const yearsByCourse = {};

  parseLines(form.elements.yearsByCourse.value).forEach(line => {
    const split = line.split('|');

    if (split.length >= 2) {
      yearsByCourse[split[0].trim()] =
        split.slice(1).join('|')
          .split(',')
          .map(x => x.trim())
          .filter(Boolean);
    }
  });

  const payload = {
    siteName: form.elements.siteName.value,
    tagline: form.elements.tagline.value,
    logoText: form.elements.logoText.value,
    announcement: form.elements.announcement.value,
    primaryColor: form.elements.primaryColor.value,
    accentColor: form.elements.accentColor.value,
    fee: Number(form.elements.fee.value),
    registrationOpen: form.elements.registrationOpen.checked,
    courses,
    yearsByCourse,
    sections: form.elements.sections.value
      .split(',')
      .map(x => x.trim())
      .filter(Boolean),
    customFields: readCustomFieldEditor(),
    welcomePopup: {
      enabled: form.elements.welcomeEnabled.checked,
      title: form.elements.welcomeTitle.value,
      message: form.elements.welcomeMessage.value
    }
  };

  try {
    await api('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    message($('#adminMessage'), 'Website settings saved.');
    await loadPublic();
  } catch (error) {
    message($('#adminMessage'), error.message, true);
  }
});

$('#qrForm').addEventListener('submit', async event => {
  event.preventDefault();

  try {
    await api('/api/admin/qr', {
      method: 'POST',
      body: new FormData(event.currentTarget)
    });

    message($('#adminMessage'), 'QR image updated.');
    await loadPublic();
  } catch (error) {
    message($('#adminMessage'), error.message, true);
  }
});

async function loadStudents() {
  try {
    const { students } = await api('/api/admin/students');
    const list = $('#studentList');

    list.replaceChildren();

    if (!students.length) {
      list.textContent = 'No student registrations yet.';
      return;
    }

    students.forEach(student => {
      const card = document.createElement('div');
      card.className = 'student-card';

      const title = document.createElement('strong');
      title.textContent =
        `${student.fullName} · ${student.studentId}`;

      const status = document.createElement('span');
      status.className = `status ${student.paymentStatus}`;
      status.textContent = student.paymentStatus.toUpperCase();

      const info = document.createElement('p');
      info.textContent =
        `Mobile: ${student.mobile} | Course: ${student.course || '-'} | Year: ${student.year || '-'} | Section: ${student.section || '-'}`;

      const ref = document.createElement('p');
      ref.textContent =
        `UTR / Reference: ${student.paymentReference || 'Not submitted'}`;

      card.append(title, status, info, ref);

      if (student.paymentScreenshot) {
        const image = document.createElement('img');
        image.className = 'proof-image';
        image.src = student.paymentScreenshot;
        image.alt = 'Student payment screenshot';
        card.append(image);
      }

      const actions = document.createElement('div');
      actions.className = 'student-actions';

      [['paid', 'Approve payment'], ['rejected', 'Reject'], ['pending', 'Set pending']]
        .forEach(([value, label]) => {
          const button = document.createElement('button');
          button.className = 'secondary';
          button.textContent = label;
          button.addEventListener('click', () => {
            changeStatus(student._id, value);
          });
          actions.append(button);
        });

      const del = document.createElement('button');
      del.className = 'secondary danger';
      del.textContent = 'Delete';
      del.addEventListener('click', () => deleteStudent(student._id));

      actions.append(del);
      card.append(actions);
      list.append(card);
    });
  } catch (error) {
    $('#studentList').textContent = error.message;
  }
}

async function changeStatus(id, status) {
  try {
    await api(`/api/admin/students/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });

    await loadStudents();
    message($('#adminMessage'), 'Student payment status updated.');
  } catch (error) {
    message($('#adminMessage'), error.message, true);
  }
}

async function deleteStudent(id) {
  if (!confirm('Delete this student record? This cannot be undone.')) return;

  try {
    await api(`/api/admin/students/${id}`, { method: 'DELETE' });
    await loadStudents();
  } catch (error) {
    message($('#adminMessage'), error.message, true);
  }
}

$('#refreshStudents').addEventListener('click', loadStudents);

document.querySelectorAll('.logout').forEach(button => {
  button.addEventListener('click', async () => {
    try {
      await api('/api/logout', json({}));
      showPanel('authPanel');
      setTab('login');
      await loadPublic();
    } catch {
      location.reload();
    }
  });
});

/* =========================================
   FORGOT PASSWORD - REAL SMS OTP
   ========================================= */

$('#forgotPasswordBtn')?.addEventListener('click', () => {
  $('#registerForm').classList.add('hidden');
  $('#loginForm').classList.add('hidden');
  $('#adminForm').classList.add('hidden');

  document.querySelectorAll('.tab').forEach(button => {
    button.classList.remove('active');
  });

  $('#forgotPasswordForm').classList.remove('hidden');

  $('#forgotMobileStep').classList.remove('hidden');
  $('#forgotOtpStep').classList.add('hidden');
  $('#forgotNewPasswordStep').classList.add('hidden');

  $('#forgotMobile').value = '';
  $('#resetOtp').value = '';
  $('#newPassword').value = '';
  $('#confirmNewPassword').value = '';

  message(
    $('#forgotMessage'),
    'Enter your registered mobile number.'
  );
});

$('#sendResetOtp')?.addEventListener('click', async () => {
  const mobile = $('#forgotMobile').value.trim();

  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return message(
      $('#forgotMessage'),
      'Enter a valid 10-digit Indian mobile number.',
      true
    );
  }

  const button = $('#sendResetOtp');
  button.disabled = true;

  try {
    const data = await api(
      '/api/password/forgot/send',
      json({ mobile })
    );

    message($('#forgotMessage'), data.message);

    $('#forgotMobileStep').classList.add('hidden');
    $('#forgotOtpStep').classList.remove('hidden');
  } catch (error) {
    message($('#forgotMessage'), error.message, true);
  } finally {
    button.disabled = false;
  }
});

$('#verifyResetOtp')?.addEventListener('click', async () => {
  const otp = $('#resetOtp').value.trim();

  if (!/^\d{6}$/.test(otp)) {
    return message(
      $('#forgotMessage'),
      'Enter the 6-digit OTP.',
      true
    );
  }

  const button = $('#verifyResetOtp');
  button.disabled = true;

  try {
    const data = await api(
      '/api/password/forgot/verify',
      json({ otp })
    );

    message($('#forgotMessage'), data.message);

    $('#forgotOtpStep').classList.add('hidden');
    $('#forgotNewPasswordStep').classList.remove('hidden');
  } catch (error) {
    message($('#forgotMessage'), error.message, true);
  } finally {
    button.disabled = false;
  }
});

$('#resetPasswordBtn')?.addEventListener('click', async () => {
  const password = $('#newPassword').value;
  const confirmPassword = $('#confirmNewPassword').value;

  if (password.length < 8) {
    return message(
      $('#forgotMessage'),
      'Password must contain at least 8 characters.',
      true
    );
  }

  if (password.length > 128) {
    return message(
      $('#forgotMessage'),
      'Password is too long.',
      true
    );
  }

  if (password !== confirmPassword) {
    return message(
      $('#forgotMessage'),
      'Passwords do not match.',
      true
    );
  }

  const button = $('#resetPasswordBtn');
  button.disabled = true;

  try {
    const data = await api(
      '/api/password/forgot/reset',
      json({ password })
    );

    $('#forgotPasswordForm').classList.add('hidden');

    setTab('login');

    message($('#authMessage'), data.message);
  } catch (error) {
    message($('#forgotMessage'), error.message, true);
  } finally {
    button.disabled = false;
  }
});

$('#backToLogin')?.addEventListener('click', () => {
  setTab('login');
});

/* =========================================
   START PORTAL
   ========================================= */

(async () => {
  try {
    await loadPublic();

    try {
      await loadStudent();
    } catch {
      showPanel('authPanel');
    }
  } catch (error) {
    message(
      $('#authMessage'),
      'Server is starting or unavailable. Please refresh in a moment.',
      true
    );
  }
})();
