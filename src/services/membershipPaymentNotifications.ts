import { doc, setDoc } from 'firebase/firestore';
import { auth, db, getAuthHeaders, handleFirestoreError, OperationType } from './firebaseAuth';
import {
  CustomMembershipPriceBreakdown,
  CustomMembershipSelection,
} from '../config/membershipPricingConfig';
import {
  CommercialNotificationItem,
  readCommercialAgreements,
  saveCommercialAgreements,
  upsertCommercialOpportunity,
} from './commercialNegotiationService';
import { ALEJANDRA_TEACHER_ID, getTeacherProfiles } from './privateLessonsService';

export const VOYAGER_MESSAGING_STORAGE_KEY = 'voyager_messaging_clean_v6';
export const VOYAGER_ADMIN_NOTIFICATIONS_KEY = 'voyager_admin_mensajeria_notifications_v1';
export const VOYAGER_MESSAGING_EXTERNAL_SYNC_EVENT = 'voyager:messaging-external-sync';

export interface PaymentInvoicePayload {
  id: string;
  invoiceNumber: string;
  periodEn: string;
  periodEs: string;
  billingDateEn: string;
  billingDateEs: string;
  planNameEn: string;
  planNameEs: string;
  amount: number;
  cardLabel: string;
  status: 'paid' | 'pending' | 'failed';
  recipient: string;
  billingEmail: string;
}

export interface PaymentNotificationDispatchInput {
  bill: PaymentInvoicePayload;
  studentName: string;
  studentEmail: string;
  cardBrand: string;
  cardLast4: string;
  selection: CustomMembershipSelection;
  breakdown: CustomMembershipPriceBreakdown;
  selectedLang: 'EN' | 'ES';
}

export interface PaymentNotificationDispatchResult {
  invoiceNumber: string;
  studentEmail: string;
  teacherName: string;
  adminNotified: boolean;
  teacherNotified: boolean;
  emailCopyRecorded: boolean;
  serverReceiptId?: string;
}

function formatCompactDate(d: Date): { short: string; full: string } {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return {
    short: `${dd}/${mm}/${yy}`,
    full: `${dd}/${mm}/${yy}, ${timeStr}`,
  };
}

function stripZeroDecimals(amount: number): string {
  const fixed = amount.toFixed(2);
  return fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed;
}

/**
 * Orchestrates post-payment actions when a student completes Demo payment:
 * 1. Confirms receipt with backend `/api/confirm-payment` (graceful fallback).
 * 2. Marks commercial proposal as accepted & notifies the Profe's commercial panel.
 * 3. Delivers Mensajería notifications to Student (invoice + email copy), PROFE, and Admin.
 * 4. Persists invoice & notification records to Firestore under `users/{uid}/...` when signed in.
 */
export async function dispatchMembershipPaymentNotifications(
  input: PaymentNotificationDispatchInput
): Promise<PaymentNotificationDispatchResult> {
  const {
    bill,
    studentName,
    studentEmail,
    cardBrand,
    cardLast4,
    selection,
    breakdown,
    selectedLang,
  } = input;

  const isEn = selectedLang === 'EN';
  const now = new Date();
  const nowIso = now.toISOString();
  const { short: dateShort, full: dateFull } = formatCompactDate(now);
  const formattedAmount = `$${stripZeroDecimals(bill.amount)} USD`;

  const agreements = readCommercialAgreements();
  const teachers = getTeacherProfiles();
  const prefLower = (agreements.teacherPreferences || '').toLowerCase();
  const assignedTeacher =
    teachers.find(
      (t) =>
        (prefLower && t.name.toLowerCase().includes(prefLower.split('(')[0].trim())) ||
        t.id === ALEJANDRA_TEACHER_ID
    ) || teachers[0];

  const teacherId = assignedTeacher?.id || ALEJANDRA_TEACHER_ID;
  const teacherName = assignedTeacher?.name || 'Alejandra François';
  const teacherEmail = assignedTeacher?.email || 'alejandra@usavoyager.com';
  const resolvedEmail = (bill.billingEmail || studentEmail || 'theorangesnowman@gmail.com').trim();

  // 1. Mark active proposal / agreements as accepted
  const acceptedAgreements = saveCommercialAgreements(
    {
      proposalStatus: 'accepted',
      activatedAt: nowIso,
      lastConfirmationId: bill.invoiceNumber,
    },
    { updatedBy: 'student' }
  );

  // 2. Notify Profe in Commercial Opportunities system
  const teacherNotif: CommercialNotificationItem = {
    id: `notif-pay-${bill.id}`,
    recipient: 'teacher',
    title: isEn
      ? `Membership payment received — ${studentName}`
      : `Pago de membresía recibido — ${studentName}`,
    message: isEn
      ? `${studentName} paid ${formattedAmount} (${bill.planNameEn}, #${bill.invoiceNumber}). Plan: ${selection.voyagerHours}h Voyager, ${selection.privateTeacherHours}h private, ${selection.groupTeacherHours}h group, ${selection.personalizedLessons} personalized lessons.`
      : `${studentName} completó el pago por ${formattedAmount} (${bill.planNameEs}, #${bill.invoiceNumber}). Plan: ${selection.voyagerHours} hrs Voyager, ${selection.privateTeacherHours} hrs privadas, ${selection.groupTeacherHours} hrs grupales, ${selection.personalizedLessons} lecciones personalizadas.`,
    severity: 'confirmed',
    isDemoSimulation: true,
    createdAt: nowIso,
    read: false,
  };

  upsertCommercialOpportunity({
    teacherId,
    teacherName,
    outcome: 'full_sale',
    closingMode: 'full_sale',
    agreements: acceptedAgreements,
    proposalSnapshot: selection,
    pricingBreakdown: breakdown,
    notifications: [teacherNotif],
  });

  // 3. Build Mensajería messages for Student (with email copy), PROFE, and Admin
  const periodLabel = isEn ? bill.periodEn : bill.periodEs;
  const planLabel = isEn ? bill.planNameEn : bill.planNameEs;

  const studentInvoiceMessage = {
    id: `inv-msg-${bill.id}`,
    sender: isEn ? 'USA Voyager Billing' : 'Facturación USA Voyager',
    senderEmail: 'billing@usavoyager.com',
    date: dateShort,
    fullDate: dateFull,
    subject: isEn
      ? `Payment Confirmed & Invoice Available — ${periodLabel} (#${bill.invoiceNumber})`
      : `Pago Confirmado y Factura Disponible — ${periodLabel} (#${bill.invoiceNumber})`,
    preview: isEn
      ? `Paid ${formattedAmount} · Copy sent to ${resolvedEmail}.`
      : `Pagado ${formattedAmount} · Copia enviada a ${resolvedEmail}.`,
    subtitle: isEn
      ? `Official receipt & email copy dispatched to ${resolvedEmail}.`
      : `Comprobante oficial y copia enviada por correo a ${resolvedEmail}.`,
    category: 'account',
    channel: 'voyager',
    invoiceBillId: bill.id,
    isUnread: true,
    body: isEn
      ? `Hello ${studentName},

Your membership payment has been confirmed (Demo) and your official invoice is now ready in the Invoices section.

Summary:
1. Invoice number: #${bill.invoiceNumber}
2. Plan: ${planLabel}
3. Total paid: ${formattedAmount} — Status: Paid
4. Payment method: ${bill.cardLabel}
5. Email copy sent to: ${resolvedEmail}
6. Assigned teacher notified: ${teacherName} (via Mensajería)
7. Administration notified: USA Voyager Admin (via Mensajería)

Thank you for learning with USA Voyager.

Best regards,
Billing & Accounts
USA Voyager`
      : `Hola ${studentName},

Tu pago de membresía ha sido confirmado (Demo) y tu factura oficial ya está disponible en la sección Facturas.

Resumen del pago:
1. Folio de factura: #${bill.invoiceNumber}
2. Concepto: ${planLabel}
3. Total pagado: ${formattedAmount} — Estado: Pagada
4. Método de pago: ${bill.cardLabel}
5. Copia enviada al correo del estudiante: ${resolvedEmail}
6. Profe notificado(a): ${teacherName} (por Mensajería)
7. Administración notificada: Admin USA Voyager (por Mensajería)

¡Gracias por continuar tu aprendizaje con USA Voyager!

Atentamente,
Facturación y Cuentas
USA Voyager`,
    attachment: {
      name: `Factura_USA_Voyager_${bill.invoiceNumber}.pdf`,
      size: '148 KB',
      type: 'pdf',
    },
  };

  const profeMessage = {
    id: `profe-pay-${bill.id}`,
    sender: teacherName,
    senderEmail: teacherEmail,
    date: dateShort,
    fullDate: dateFull,
    subject: isEn
      ? `Teacher Notification (Profe): New Paid Plan — ${studentName} (#${bill.invoiceNumber})`
      : `Aviso para Profe: Nuevo Pago Confirmado — ${studentName} (#${bill.invoiceNumber})`,
    preview: isEn
      ? `${teacherName} was notified of your ${planLabel} (${selection.privateTeacherHours}h private, ${selection.groupTeacherHours}h group).`
      : `Se notificó a ${teacherName} tu pago de ${planLabel} (${selection.privateTeacherHours} hrs privadas, ${selection.groupTeacherHours} hrs grupales).`,
    subtitle: isEn
      ? 'Profe notification delivered via Mensajería.'
      : 'Notificación al Profe entregada mediante Mensajería.',
    category: 'education',
    channel: 'profe',
    invoiceBillId: bill.id,
    isUnread: true,
    body: isEn
      ? `Profe Notification — USA Voyager Mensajería

Recipient: ${teacherName} (${teacherEmail})
Student: ${studentName} (${resolvedEmail})
Invoice: #${bill.invoiceNumber} · ${formattedAmount} (Paid · Demo)
Plan: ${planLabel}

Contracted hours:
• Voyager practice: ${selection.voyagerHours} hrs
• Private classes with teacher: ${selection.privateTeacherHours} hrs
• Group classes with teacher: ${selection.groupTeacherHours} hrs
• Personalized lessons: ${selection.personalizedLessons}

Please coordinate upcoming live classes with ${studentName} through Mensajería and Calendar.

USA Voyager Academic Coordination`
      : `Aviso para Profe — Mensajería USA Voyager

Destinatario: ${teacherName} (${teacherEmail})
Estudiante: ${studentName} (${resolvedEmail})
Factura: #${bill.invoiceNumber} · ${formattedAmount} (Pagada · Demo)
Plan: ${planLabel}

Horas contratadas:
• Práctica con Voyager: ${selection.voyagerHours} hrs
• Clases privadas con docente: ${selection.privateTeacherHours} hrs
• Clases grupales con docente: ${selection.groupTeacherHours} hrs
• Lecciones personalizadas: ${selection.personalizedLessons}

Ya puedes coordinar las próximas sesiones con ${studentName} desde Mensajería y el Calendario.

Coordinación Académica USA Voyager`,
  };

  const adminMessage = {
    id: `admin-pay-${bill.id}`,
    sender: isEn ? 'USA Voyager Administration' : 'Administración USA Voyager',
    senderEmail: 'admin@usavoyager.com',
    date: dateShort,
    fullDate: dateFull,
    subject: isEn
      ? `Admin Notice: Membership Payment Confirmed — ${studentName} (#${bill.invoiceNumber})`
      : `Aviso a Administración: Pago de Membresía Confirmado — ${studentName} (#${bill.invoiceNumber})`,
    preview: isEn
      ? `Admin notified · ${formattedAmount} (${bill.cardLabel}) · Copy sent to ${resolvedEmail}.`
      : `Admin notificado · ${formattedAmount} (${bill.cardLabel}) · Copia enviada a ${resolvedEmail}.`,
    subtitle: isEn
      ? 'Administrative ledger notice via Mensajería.'
      : 'Registro administrativo enviado por Mensajería.',
    category: 'account',
    channel: 'voyager',
    invoiceBillId: bill.id,
    isUnread: true,
    isImportant: true,
    body: isEn
      ? `Administration Notice — USA Voyager Mensajería

New membership payment recorded (Demo):
• Invoice Folio: #${bill.invoiceNumber}
• Student: ${studentName} (${resolvedEmail})
• Amount: ${formattedAmount} (${bill.cardLabel})
• Plan: ${planLabel}
• Assigned Teacher (Profe): ${teacherName}
• Student Email Copy: Queued & logged for ${resolvedEmail}
• Profe Notification: Delivered via Mensajería

USA Voyager Billing & Administration`
      : `Aviso a Administración — Mensajería USA Voyager

Nuevo pago de membresía registrado (Demo):
• Folio de factura: #${bill.invoiceNumber}
• Estudiante: ${studentName} (${resolvedEmail})
• Monto: ${formattedAmount} (${bill.cardLabel})
• Plan: ${planLabel}
• Docente asignado (Profe): ${teacherName}
• Copia al correo del estudiante: Registrada y enviada a ${resolvedEmail}
• Aviso al Profe: Entregado vía Mensajería

Administración y Facturación USA Voyager`,
  };

  // Persist into Mensajería localStorage (deduplicated) + dedicated Admin notifications list
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(VOYAGER_MESSAGING_STORAGE_KEY);
      const existing: any[] = raw ? JSON.parse(raw) : [];
      const existingIds = new Set(Array.isArray(existing) ? existing.map((m) => m?.id) : []);
      const toPrepend = [studentInvoiceMessage, profeMessage, adminMessage].filter(
        (m) => !existingIds.has(m.id)
      );
      if (toPrepend.length > 0) {
        const merged = [...toPrepend, ...(Array.isArray(existing) ? existing : [])];
        localStorage.setItem(VOYAGER_MESSAGING_STORAGE_KEY, JSON.stringify(merged));
      }
    } catch {
      // ignore storage errors
    }

    try {
      const rawAdmin = localStorage.getItem(VOYAGER_ADMIN_NOTIFICATIONS_KEY);
      const existingAdmin: any[] = rawAdmin ? JSON.parse(rawAdmin) : [];
      const adminEntry = {
        id: adminMessage.id,
        invoiceNumber: bill.invoiceNumber,
        billId: bill.id,
        studentName,
        studentEmail: resolvedEmail,
        teacherName,
        amount: bill.amount,
        cardLabel: bill.cardLabel,
        planName: planLabel,
        emailCopySentTo: resolvedEmail,
        createdAt: nowIso,
        read: false,
      };
      localStorage.setItem(
        VOYAGER_ADMIN_NOTIFICATIONS_KEY,
        JSON.stringify([adminEntry, ...(Array.isArray(existingAdmin) ? existingAdmin : []).slice(0, 49)])
      );
    } catch {
      // ignore
    }

    // Dispatch live browser events so Mensajería and Membership UI stay synced
    window.dispatchEvent(
      new CustomEvent(VOYAGER_MESSAGING_EXTERNAL_SYNC_EVENT, {
        detail: {
          messages: [studentInvoiceMessage, profeMessage, adminMessage],
          bill,
        },
      })
    );
    window.dispatchEvent(
      new CustomEvent('voyager_invoice_generated', {
        detail: { bill },
      })
    );
  }

  // 4. Persist invoice + notification log to Firestore under existing users/{uid}/{allPaths=**} rule
  if (auth.currentUser) {
    const uid = auth.currentUser.uid;
    const invoicePath = `users/${uid}/invoices/${bill.id}`;
    const notifPath = `users/${uid}/mensajeriaNotifications/${bill.id}`;

    setDoc(
      doc(db, 'users', uid, 'invoices', bill.id),
      {
        ...bill,
        studentName,
        studentEmail: resolvedEmail,
        teacherId,
        teacherName,
        emailCopySentTo: resolvedEmail,
        profeNotified: true,
        adminNotified: true,
        createdAt: nowIso,
      },
      { merge: true }
    ).catch((err) => {
      try {
        handleFirestoreError(err, OperationType.WRITE, invoicePath);
      } catch (logged) {
        console.warn('Invoice persisted locally; Firestore sync note:', logged);
      }
    });

    setDoc(
      doc(db, 'users', uid, 'mensajeriaNotifications', bill.id),
      {
        invoiceNumber: bill.invoiceNumber,
        studentEmailCopy: resolvedEmail,
        teacherNotified: teacherName,
        adminNotified: true,
        channels: ['voyager', 'profe', 'admin'],
        createdAt: nowIso,
      },
      { merge: true }
    ).catch((err) => {
      try {
        handleFirestoreError(err, OperationType.WRITE, notifPath);
      } catch (logged) {
        console.warn('Mensajería notification persisted locally; Firestore sync note:', logged);
      }
    });
  }

  // 5. Record receipt on backend `/api/confirm-payment` (authenticated, server-priced)
  let serverReceiptId: string | undefined;
  try {
    if (auth.currentUser) {
      const authHeaders = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/confirm-payment', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          paymentIntentId: `pi_demo_${Date.now()}`,
          customerName: studentName,
          customerEmail: resolvedEmail,
          cardLast4: cardLast4 || '4242',
          cardBrand: cardBrand || 'Visa',
          amount: bill.amount,
          description: `${planLabel} — #${bill.invoiceNumber}`,
          itemTitle: planLabel,
          optionType: 'custom_membership',
          customSelection: selection,
          idempotencyKey: `bill_${bill.id}`,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.receiptId) serverReceiptId = String(data.receiptId);
      }
    }
  } catch {
    // non-fatal in offline/demo mode
  }

  return {
    invoiceNumber: bill.invoiceNumber,
    studentEmail: resolvedEmail,
    teacherName,
    adminNotified: true,
    teacherNotified: true,
    emailCopyRecorded: true,
    serverReceiptId,
  };
}
