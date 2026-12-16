import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APPROVED_PASSPORT_ROLE_HEX,
  resolvePassportRole,
  resolveOrganizationalRoleFromServerAuth,
  resolveRoleExperience,
  SIMULATED_ROLES,
  type PassportRole,
} from '../src/services/adminRoleSimProvider';
import type { ServerAuthContext } from '../src/services/firebaseAuth';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  FAIL  ${name}\n        ${err?.message || err}`);
    failed++;
  }
}

console.log('\nUSA Voyager — Passport Colors & Role-Based Identity Verification\n');

// 1. Exact Approved Color Palette Preservation in src/index.css
test('Approved passport palette hex/rgba values preserved verbatim in src/index.css', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');

  // Ensure zero legacy membership-tier selectors remain
  assert.ok(!css.includes('data-passport-tier'), 'Legacy data-passport-tier selectors must be removed from src/index.css');

  // Student — Approved Blue
  assert.ok(css.includes('[data-passport-role="student"]'), 'Student role selector missing');
  for (const token of [
    '--passport-bg: #0D1E4A;',
    '--passport-border: #091538;',
    '--passport-surface: #0B1940;',
    '--passport-menu-bg: rgba(8, 21, 46, 0.95);',
    '--passport-glow: rgba(24, 52, 120, 0.20);',
    '--index-card-bg: #D4DAE6;',
    '--index-card-tab-hover: #DFE4EC;',
    '--index-card-tab-inactive: #EAEEF4;',
  ]) {
    assert.ok(css.includes(token), `Missing approved Student Blue token: ${token}`);
  }

  // Teacher — Approved Burgundy
  assert.ok(css.includes('[data-passport-role="teacher"]'), 'Teacher role selector missing');
  for (const token of [
    '--passport-bg: #2C0C14;',
    '--passport-border: #1E070D;',
    '--passport-surface: #230910;',
    '--passport-menu-bg: rgba(30, 8, 14, 0.96);',
    '--passport-glow: rgba(74, 22, 35, 0.20);',
    '--index-card-bg: #E3D6D9;',
    '--index-card-tab-hover: #EBE1E4;',
    '--index-card-tab-inactive: #F3EDEE;',
  ]) {
    assert.ok(css.includes(token), `Missing approved Teacher Burgundy token: ${token}`);
  }

  // Administrator — Approved Forest Green
  assert.ok(css.includes('[data-passport-role="admin"]'), 'Administrator role selector missing');
  for (const token of [
    '--passport-bg: #03291B;',
    '--passport-border: #011A11;',
    '--passport-surface: #022015;',
    '--passport-menu-bg: rgba(2, 30, 19, 0.96);',
    '--passport-glow: rgba(8, 62, 41, 0.12);',
    '--index-card-bg: #D5E3DD;',
    '--index-card-tab-hover: #E0EAE6;',
    '--index-card-tab-inactive: #EBF2EF;',
  ]) {
    assert.ok(css.includes(token), `Missing approved Administrator Forest Green token: ${token}`);
  }

  assert.equal(APPROVED_PASSPORT_ROLE_HEX.student, '#0D1E4A');
  assert.equal(APPROVED_PASSPORT_ROLE_HEX.teacher, '#2C0C14');
  assert.equal(APPROVED_PASSPORT_ROLE_HEX.admin, '#03291B');
});

// 2. Federico (Owner & Super Admin) defaults to Student experience + Blue passport (no separate Super Admin passport/dashboard)
test('Federico (Super Administrator) defaults to Student experience and Blue passport', () => {
  const superAdminCtx: ServerAuthContext = {
    authenticated: true,
    uid: 'owner-federico',
    email: 'theorangesnowman@gmail.com',
    role: 'SUPER_ADMIN',
    isAdmin: true,
    isSuperAdmin: true,
    isInstitutionalAdmin: false,
    isTeacher: false,
    institutionId: null,
  };

  assert.equal(resolveOrganizationalRoleFromServerAuth(superAdminCtx), 'student');
  assert.equal(resolvePassportRole('SUPER_ADMIN'), 'student');
  assert.equal(APPROVED_PASSPORT_ROLE_HEX[resolveOrganizationalRoleFromServerAuth(superAdminCtx)], '#0D1E4A');
});

// 3. Non-Super-Admin organizational role resolution
test('Standard organizational roles resolve cleanly to Blue, Burgundy, and Forest Green', () => {
  const teacherCtx: ServerAuthContext = {
    authenticated: true,
    uid: 'teacher-1',
    email: 'teacher@usavoyager.com',
    role: 'TEACHER',
    isAdmin: false,
    isSuperAdmin: false,
    isInstitutionalAdmin: false,
    isTeacher: true,
    institutionId: 'inst_1',
  };
  const instAdminCtx: ServerAuthContext = {
    authenticated: true,
    uid: 'inst-admin-1',
    email: 'admin@school.edu',
    role: 'INSTITUTIONAL_ADMIN',
    isAdmin: true,
    isSuperAdmin: false,
    isInstitutionalAdmin: true,
    isTeacher: false,
    institutionId: 'inst_1',
  };
  const studentCtx: ServerAuthContext = {
    authenticated: true,
    uid: 'student-1',
    email: 'student@example.com',
    role: 'STUDENT',
    isAdmin: false,
    isSuperAdmin: false,
    isInstitutionalAdmin: false,
    isTeacher: false,
    institutionId: null,
  };

  assert.equal(resolveOrganizationalRoleFromServerAuth(studentCtx), 'student');
  assert.equal(resolveOrganizationalRoleFromServerAuth(teacherCtx), 'teacher');
  assert.equal(resolveOrganizationalRoleFromServerAuth(instAdminCtx), 'admin');
  assert.equal(resolveOrganizationalRoleFromServerAuth(null), 'student');
});

// 4. Membership independence (Tourist, Resident, Citizen never alter passport role/color)
test('Tourist, Resident, and Citizen memberships remain completely independent of passport colors', () => {
  const liveAgentSrc = fs.readFileSync(path.resolve('src/components/LiveAgent.tsx'), 'utf8');
  assert.ok(!liveAgentSrc.includes('data-passport-tier='), 'LiveAgent must not bind data-passport-tier');
  assert.ok(liveAgentSrc.includes('data-passport-role={activePassportRole}'), 'LiveAgent must bind data-passport-role');

  for (const membershipLabel of ['FREE', 'BASIC', 'PRO', 'TOURIST', 'RESIDENT', 'CITIZEN']) {
    assert.equal(resolvePassportRole(membershipLabel), 'student', `${membershipLabel} must not map to teacher/admin passport`);
  }
});

// 5. All Three Role Transitions (Student -> Teacher -> Administrator -> Student)
test('All three role transitions update passport color, dashboard, greeting, and context cleanly in EN & ES', () => {
  const transitions: Array<{
    role: PassportRole;
    expectedHex: string;
    expectedTab: 'roadmap' | 'teachers' | 'admin';
    expectedHash: string;
    expectedDomain: 'PLATFORM_GUIDE' | 'TEACHER_BRIEFING' | 'ADMIN_BI';
    expectedWordEn: string;
    expectedWordEs: string;
  }> = [
    {
      role: 'student',
      expectedHex: '#0D1E4A',
      expectedTab: 'roadmap',
      expectedHash: '#/roadmap',
      expectedDomain: 'PLATFORM_GUIDE',
      expectedWordEn: 'Student',
      expectedWordEs: 'Estudiante',
    },
    {
      role: 'teacher',
      expectedHex: '#2C0C14',
      expectedTab: 'teachers',
      expectedHash: '#/teachers',
      expectedDomain: 'TEACHER_BRIEFING',
      expectedWordEn: 'Teacher',
      expectedWordEs: 'Docente',
    },
    {
      role: 'admin',
      expectedHex: '#03291B',
      expectedTab: 'admin',
      expectedHash: '#/admin',
      expectedDomain: 'ADMIN_BI',
      expectedWordEn: 'Administrator',
      expectedWordEs: 'Administrador',
    },
    {
      role: 'student',
      expectedHex: '#0D1E4A',
      expectedTab: 'roadmap',
      expectedHash: '#/roadmap',
      expectedDomain: 'PLATFORM_GUIDE',
      expectedWordEn: 'Student',
      expectedWordEs: 'Estudiante',
    },
  ];

  for (const step of transitions) {
    assert.equal(APPROVED_PASSPORT_ROLE_HEX[step.role], step.expectedHex);
    assert.equal(SIMULATED_ROLES[step.role].defaultTab, step.expectedTab);

    const expEn = resolveRoleExperience(step.role, 'EN', 'Federico Sandoval (Admin)');
    assert.equal(expEn.passportRole, step.role);
    assert.equal(expEn.defaultTab, step.expectedTab);
    assert.equal(expEn.defaultHash, step.expectedHash);
    assert.equal(expEn.contextDomain, step.expectedDomain);
    assert.ok(expEn.greetingSpeech.includes('Federico'), 'EN greeting should address Federico');
    assert.ok(!expEn.greetingSpeech.includes('(Admin)'), 'EN greeting should strip internal (Admin) suffix');
    assert.ok(expEn.greetingSpeech.includes(step.expectedWordEn), `EN greeting should reference ${step.expectedWordEn}`);

    const expEs = resolveRoleExperience(step.role, 'ES', 'Federico Sandoval (Admin)');
    assert.equal(expEs.passportRole, step.role);
    assert.equal(expEs.defaultTab, step.expectedTab);
    assert.equal(expEs.defaultHash, step.expectedHash);
    assert.equal(expEs.contextDomain, step.expectedDomain);
    assert.ok(expEs.greetingSpeech.includes('Federico'), 'ES greeting should address Federico');
    assert.ok(expEs.greetingSpeech.includes(step.expectedWordEs), `ES greeting should reference ${step.expectedWordEs}`);
  }
});

// 6. NavigationDrawer & AdminRoleSwitcherBar expose exclusively the 3 organizational roles to verified SUPER_ADMIN
test('NavigationDrawer & AdminRoleSwitcherBar gate 3-role switcher strictly to verified SUPER_ADMIN', () => {
  const drawerSrc = fs.readFileSync(path.resolve('src/components/NavigationDrawer.tsx'), 'utf8');
  assert.ok(drawerSrc.includes("serverAuth.role === 'SUPER_ADMIN'"), 'NavigationDrawer role switcher must check SUPER_ADMIN');
  assert.ok(drawerSrc.includes("['student', 'teacher', 'admin']"), 'NavigationDrawer must offer exclusively Student, Teacher, Administrator');
  assert.ok(drawerSrc.includes("activePassportRole === 'teacher'"), 'NavigationDrawer must adapt navigation for Teacher role');
  assert.ok(drawerSrc.includes("activePassportRole === 'admin'"), 'NavigationDrawer must adapt navigation for Administrator role');
  assert.ok(drawerSrc.includes("activePassportRole === 'student'"), 'NavigationDrawer must adapt navigation for Student role');

  const barSrc = fs.readFileSync(path.resolve('src/components/AdminRoleSwitcherBar.tsx'), 'utf8');
  assert.ok(barSrc.includes("serverAuth.isSuperAdmin") && barSrc.includes("SUPER_ADMIN"), 'AdminRoleSwitcherBar must stay SUPER_ADMIN gated');
  assert.ok(barSrc.includes("['student', 'teacher', 'admin']"), 'AdminRoleSwitcherBar must offer exclusively Student, Teacher, Administrator');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
