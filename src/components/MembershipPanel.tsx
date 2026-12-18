import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  Mail,
  Pencil,
  Plus,
  Printer,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { WarningExclamationIcon } from './WarningExclamationIcon';
import { auth } from '../services/firebaseAuth';
import {
  buildCustomMembershipConsultationPrompt,
  CustomMembershipBuilder,
} from './CustomMembershipBuilder';
import { sanitizeUserProfileNames } from './RoadmapPanel';
import {
  calculateCustomMembershipPrice,
  CustomMembershipSelection,
  MEMBERSHIP_ADMIN_PRICING_CONFIG,
  MembershipCurrencyCode,
  resolveMembershipCurrency,
} from '../config/membershipPricingConfig';
import {
  CustomMembershipUpdateDetail,
  readCustomMembershipDraft,
  saveCustomMembershipDraft,
  VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT,
} from '../services/customMembershipStore';
import {
  CommercialRequirementsAgreements,
  commitMembershipAvailabilityToCalendar,
  hasActiveProposalCondition,
  MembershipCalculatorResetDetail,
  readCommercialAgreements,
  syncSelectionIntoCommercialAgreements,
  VOYAGER_COMMERCIAL_AGREEMENTS_EVENT,
  VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT,
} from '../services/commercialNegotiationService';
import {
  dispatchMembershipPaymentNotifications,
  PaymentNotificationDispatchResult,
} from '../services/membershipPaymentNotifications';
import { RequirementsAgreementsBubble } from './RequirementsAgreementsBubble';

export type MembershipFolderTab = 'membership' | 'agreements' | 'creditCards' | 'bills';

export const VOYAGER_OPEN_MEMBERSHIP_TAB_EVENT = 'voyager:open-membership-tab';
export const VOYAGER_PENDING_MEMBERSHIP_TAB_KEY = 'voyager_pending_membership_tab';
export const VOYAGER_PENDING_INVOICE_ID_KEY = 'voyager_pending_invoice_id';
const VOYAGER_PLAN_TAB_CREATED_KEY = 'voyager_membership_plan_tab_created';

interface MembershipPanelProps {
  selectedLang: 'EN' | 'ES';
  isDarkMode?: boolean;
  onAskVoyager: (prompt: string) => void;
  onStopVoyagerAudio?: () => void;
  authUser?: any;
  visitorFullName?: string;
  userName?: string;
  userEmail?: string | null;
}

interface SavedPaymentMethodRecord {
  id: string;
  brand: string;
  last4: string;
  expiry: string;
  cardholderName: string;
  billingEmail: string;
  billingAddress?: string;
  zipCode: string;
}

interface MonthlyBillRecord {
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

function detectCardBrandLabel(digits: string): string {
  if (digits.startsWith('4')) return 'Visa';
  if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (digits.startsWith('6')) return 'Discover';
  return 'Visa';
}

function formatCardNumberDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiryInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export const MembershipPanel: React.FC<MembershipPanelProps> = ({
  selectedLang,
  isDarkMode = false,
  onAskVoyager,
  onStopVoyagerAudio,
  authUser,
  visitorFullName,
  userName,
  userEmail,
}) => {
  const isEn = selectedLang === 'EN';

  const resolvedUser = useMemo(() => {
    const fbUser = authUser || auth.currentUser;
    let stored: any = null;
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('voyager_user_account');
        if (raw) stored = JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    const rawName =
      stored?.name ||
      fbUser?.displayName ||
      visitorFullName ||
      (userName && userName !== 'Estudiante' && userName !== 'Learner' ? userName : '') ||
      '';
    const names = sanitizeUserProfileNames({ ...(stored || {}), name: rawName });
    const email =
      stored?.email ||
      fbUser?.email ||
      userEmail ||
      '';
    const plan = String(stored?.plan || 'FREE').toUpperCase();
    return {
      fullName: names.fullName || rawName || '',
      email,
      plan,
    };
  }, [authUser, visitorFullName, userName, userEmail]);

  const [hasCreatedPlanTab, setHasCreatedPlanTab] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        return sessionStorage.getItem(VOYAGER_PLAN_TAB_CREATED_KEY) === '1';
      } catch {
        return false;
      }
    }
    return false;
  });

  const [activeTab, setActiveTab] = useState<MembershipFolderTab>(() => {
    if (typeof window !== 'undefined') {
      try {
        const pending = sessionStorage.getItem(
          VOYAGER_PENDING_MEMBERSHIP_TAB_KEY
        ) as MembershipFolderTab | null;
        if (
          pending === 'membership' ||
          pending === 'agreements' ||
          pending === 'creditCards' ||
          pending === 'bills'
        ) {
          sessionStorage.removeItem(VOYAGER_PENDING_MEMBERSHIP_TAB_KEY);
          return pending;
        }
      } catch {
        // ignore
      }
    }
    return 'membership';
  });

  // Saved Payment Methods (PCI-safe masked metadata only — never raw PAN or CVC)
  const loadSavedPaymentMethod = useCallback((): SavedPaymentMethodRecord | null => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('voyager_saved_payment_method');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.last4 === 'string' && /^\d{4}$/.test(parsed.last4)) {
            return {
              id: typeof parsed.id === 'string' && parsed.id ? parsed.id : `card-${parsed.last4}`,
              brand: typeof parsed.brand === 'string' && parsed.brand ? parsed.brand : 'Visa',
              last4: parsed.last4,
              expiry: typeof parsed.expiry === 'string' && parsed.expiry ? parsed.expiry : '08/29',
              cardholderName:
                typeof parsed.cardholderName === 'string' && parsed.cardholderName
                  ? parsed.cardholderName
                  : resolvedUser.fullName,
              billingEmail:
                typeof parsed.billingEmail === 'string' && parsed.billingEmail
                  ? parsed.billingEmail
                  : resolvedUser.email,
              billingAddress:
                typeof parsed.billingAddress === 'string' ? parsed.billingAddress : '',
              zipCode: typeof parsed.zipCode === 'string' && parsed.zipCode ? parsed.zipCode : '10001',
            };
          }
        }
      } catch {
        // ignore
      }
    }
    return null;
  }, [resolvedUser]);

  const loadSavedPaymentMethods = useCallback((): SavedPaymentMethodRecord[] => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('voyager_saved_payment_methods');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed
              .filter((item) => item && typeof item.last4 === 'string' && /^\d{4}$/.test(item.last4))
              .map((item, idx) => ({
                id: typeof item.id === 'string' && item.id ? item.id : `card-${item.last4}-${idx}`,
                brand: typeof item.brand === 'string' && item.brand ? item.brand : 'Visa',
                last4: item.last4,
                expiry: typeof item.expiry === 'string' && item.expiry ? item.expiry : '08/29',
                cardholderName:
                  typeof item.cardholderName === 'string' && item.cardholderName
                    ? item.cardholderName
                    : resolvedUser.fullName,
                billingEmail:
                  typeof item.billingEmail === 'string' && item.billingEmail
                    ? item.billingEmail
                    : resolvedUser.email,
                billingAddress:
                  typeof item.billingAddress === 'string' ? item.billingAddress : '',
                zipCode: typeof item.zipCode === 'string' && item.zipCode ? item.zipCode : '10001',
              }));
          }
        }
      } catch {
        // ignore
      }
    }
    const single = loadSavedPaymentMethod();
    return single ? [single] : [];
  }, [resolvedUser, loadSavedPaymentMethod]);

  const [savedPaymentMethod, setSavedPaymentMethod] = useState<SavedPaymentMethodRecord | null>(() =>
    loadSavedPaymentMethod()
  );
  const [savedPaymentMethods, setSavedPaymentMethods] = useState<SavedPaymentMethodRecord[]>(() =>
    loadSavedPaymentMethods()
  );
  const hasEstablishedCard = savedPaymentMethods.length > 0;
  const [isEditingCard, setIsEditingCard] = useState<boolean>(() => loadSavedPaymentMethods().length === 0);
  const [cardEditMode, setCardEditMode] = useState<'add' | 'edit'>('add');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [cardHolderInput, setCardHolderInput] = useState(() => resolvedUser.fullName || '');
  const [cardEmailInput, setCardEmailInput] = useState(() => resolvedUser.email || '');
  const [cardAddressInput, setCardAddressInput] = useState('');
  const [cardNumberInput, setCardNumberInput] = useState('');
  const [cardExpiryInput, setCardExpiryInput] = useState('');
  const [cardCvcInput, setCardCvcInput] = useState('');
  const [cardZipInput, setCardZipInput] = useState('');
  const [cardFormError, setCardFormError] = useState('');
  const [cardSavedNotice, setCardSavedNotice] = useState('');

  // Monthly Bills / Invoices
  const buildDefaultMonthlyBills = useCallback((): MonthlyBillRecord[] => {
    const email = resolvedUser.email;
    const cardLabel = savedPaymentMethod
      ? `${savedPaymentMethod.brand} •••• ${savedPaymentMethod.last4}`
      : 'Visa •••• 4242';
    const isBasic =
      resolvedUser.plan === 'BASIC' ||
      resolvedUser.plan === 'BASICO' ||
      resolvedUser.plan === 'BÁSICO';
    const currentAmount = isBasic ? 19 : 49;
    const currentPlanEn = isBasic ? 'USA Voyager Basic Plan' : 'USA Voyager Pro Plan';
    const currentPlanEs = isBasic ? 'Plan Básico USA Voyager' : 'Plan Pro USA Voyager';

    return [
      {
        id: 'bill-2026-11',
        invoiceNumber: 'VOY-2026-1101',
        periodEn: 'November 2026',
        periodEs: 'Noviembre 2026',
        billingDateEn: 'Nov 1, 2026',
        billingDateEs: '1 nov 2026',
        planNameEn: currentPlanEn,
        planNameEs: currentPlanEs,
        amount: currentAmount,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-10',
        invoiceNumber: 'VOY-2026-1001',
        periodEn: 'October 2026',
        periodEs: 'Octubre 2026',
        billingDateEn: 'Oct 1, 2026',
        billingDateEs: '1 oct 2026',
        planNameEn: 'USA Voyager Pro Plan',
        planNameEs: 'Plan Pro USA Voyager',
        amount: 49,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-09',
        invoiceNumber: 'VOY-2026-0901',
        periodEn: 'September 2026',
        periodEs: 'Septiembre 2026',
        billingDateEn: 'Sep 1, 2026',
        billingDateEs: '1 sep 2026',
        planNameEn: 'USA Voyager Pro Plan',
        planNameEs: 'Plan Pro USA Voyager',
        amount: 49,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-08',
        invoiceNumber: 'VOY-2026-0801',
        periodEn: 'August 2026',
        periodEs: 'Agosto 2026',
        billingDateEn: 'Aug 1, 2026',
        billingDateEs: '1 ago 2026',
        planNameEn: 'USA Voyager Basic Plan',
        planNameEs: 'Plan Básico USA Voyager',
        amount: 19,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-07',
        invoiceNumber: 'VOY-2026-0701',
        periodEn: 'July 2026',
        periodEs: 'Julio 2026',
        billingDateEn: 'Jul 1, 2026',
        billingDateEs: '1 jul 2026',
        planNameEn: 'USA Voyager Basic Plan',
        planNameEs: 'Plan Básico USA Voyager',
        amount: 19,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
      {
        id: 'bill-2026-06',
        invoiceNumber: 'VOY-2026-0601',
        periodEn: 'June 2026',
        periodEs: 'Junio 2026',
        billingDateEn: 'Jun 1, 2026',
        billingDateEs: '1 jun 2026',
        planNameEn: 'USA Voyager Basic Plan',
        planNameEs: 'Plan Básico USA Voyager',
        amount: 19,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: email,
      },
    ];
  }, [resolvedUser, savedPaymentMethod]);

  const [monthlyBills, setMonthlyBills] = useState<MonthlyBillRecord[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('voyager_monthly_bills');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      } catch {
        // ignore
      }
    }
    return [];
  });

  useEffect(() => {
    if (!hasEstablishedCard && activeTab === 'bills') {
      setActiveTab('creditCards');
    }
    if (!hasEstablishedCard && !isEditingCard) {
      setIsEditingCard(true);
      setCardEditMode('add');
    }
  }, [hasEstablishedCard, activeTab, isEditingCard]);

  const [billsPage, setBillsPage] = useState<number>(1);
  const [selectedBillId, setSelectedBillId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const pendingBill = sessionStorage.getItem(VOYAGER_PENDING_INVOICE_ID_KEY);
        if (pendingBill) {
          sessionStorage.removeItem(VOYAGER_PENDING_INVOICE_ID_KEY);
          return pendingBill;
        }
      } catch {
        // ignore
      }
    }
    return null;
  });
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentNotification, setPaymentNotification] =
    useState<PaymentNotificationDispatchResult | null>(null);

  // Listen for cross-app requests to jump to a specific Membership tab or Invoice
  useEffect(() => {
    const handleOpenTab = (event: Event) => {
      const detail = (
        event as CustomEvent<{ tab?: MembershipFolderTab; billId?: string | null }>
      ).detail;
      if (detail?.tab) {
        if (detail.tab === 'agreements') {
          setHasCreatedPlanTab(true);
        }
        setActiveTab(detail.tab);
      }
      if (detail?.billId !== undefined) {
        setSelectedBillId(detail.billId);
      }
    };

    const handleInvoiceGenerated = (event: Event) => {
      const bill = (event as CustomEvent<{ bill?: MonthlyBillRecord }>).detail?.bill;
      if (!bill || !bill.id) return;
      setMonthlyBills((prev) => {
        if (prev.some((b) => b.id === bill.id)) return prev;
        return [bill, ...prev];
      });
    };

    window.addEventListener(VOYAGER_OPEN_MEMBERSHIP_TAB_EVENT, handleOpenTab);
    window.addEventListener('voyager_invoice_generated', handleInvoiceGenerated);
    return () => {
      window.removeEventListener(VOYAGER_OPEN_MEMBERSHIP_TAB_EVENT, handleOpenTab);
      window.removeEventListener('voyager_invoice_generated', handleInvoiceGenerated);
    };
  }, []);

  const openCardEditor = (mode: 'add' | 'edit', targetCard?: SavedPaymentMethodRecord | null) => {
    setCardEditMode(mode);
    setEditingCardId(mode === 'edit' && targetCard ? targetCard.id : null);
    setCardHolderInput(
      mode === 'edit' && targetCard ? targetCard.cardholderName : resolvedUser.fullName
    );
    setCardEmailInput(
      mode === 'edit' && targetCard ? targetCard.billingEmail : resolvedUser.email
    );
    setCardAddressInput(
      mode === 'edit' && targetCard ? targetCard.billingAddress || '' : ''
    );
    setCardNumberInput('');
    setCardExpiryInput(mode === 'edit' && targetCard ? targetCard.expiry : '');
    setCardCvcInput('');
    setCardZipInput(mode === 'edit' && targetCard ? targetCard.zipCode : '10001');
    setCardFormError('');
    setCardSavedNotice('');
    setIsEditingCard(true);
  };

  const cancelCardEditor = () => {
    setIsEditingCard(false);
    setEditingCardId(null);
    setCardAddressInput('');
    setCardNumberInput('');
    setCardCvcInput('');
    setCardFormError('');
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedHolder = cardHolderInput.trim();
    const trimmedEmail = cardEmailInput.trim();
    const trimmedAddress = cardAddressInput.trim();
    const rawDigits = cardNumberInput.replace(/\D/g, '');
    const trimmedExpiry = cardExpiryInput.trim();
    const rawCvc = cardCvcInput.replace(/\D/g, '');
    const trimmedZip = cardZipInput.trim();

    if (!trimmedHolder) {
      setCardFormError(isEn ? 'Please enter the cardholder name.' : 'Ingresa el nombre del titular.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setCardFormError(
        isEn ? 'Please enter a valid billing email.' : 'Ingresa un correo electrónico válido.'
      );
      return;
    }
    if (rawDigits.length < 15 || rawDigits.length > 16) {
      setCardFormError(
        isEn
          ? 'Enter a valid 15 or 16-digit card number.'
          : 'Ingresa un número de tarjeta válido de 15 o 16 dígitos.'
      );
      return;
    }
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(trimmedExpiry)) {
      setCardFormError(
        isEn
          ? 'Use MM/YY format for the expiration date.'
          : 'Usa el formato MM/AA para la fecha de vencimiento.'
      );
      return;
    }
    if (rawCvc.length < 3 || rawCvc.length > 4) {
      setCardFormError(
        isEn
          ? 'Enter a valid 3 or 4-digit security code.'
          : 'Ingresa un código de seguridad válido de 3 o 4 dígitos.'
      );
      return;
    }

    const recordId =
      cardEditMode === 'edit' && editingCardId
        ? editingCardId
        : `card-${rawDigits.slice(-4)}-${Date.now().toString(36)}`;

    // PCI-safe: store ONLY masked non-sensitive metadata
    const maskedRecord: SavedPaymentMethodRecord = {
      id: recordId,
      brand: detectCardBrandLabel(rawDigits),
      last4: rawDigits.slice(-4),
      expiry: trimmedExpiry,
      cardholderName: trimmedHolder,
      billingEmail: trimmedEmail,
      billingAddress: trimmedAddress,
      zipCode: trimmedZip || '10001',
    };

    const nextCards =
      cardEditMode === 'edit' && editingCardId
        ? savedPaymentMethods.map((c) => (c.id === editingCardId ? maskedRecord : c))
        : [maskedRecord, ...savedPaymentMethods.filter((c) => c.id !== maskedRecord.id)];

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_saved_payment_method', JSON.stringify(maskedRecord));
        localStorage.setItem('voyager_saved_payment_methods', JSON.stringify(nextCards));
      } catch {
        // ignore quota errors
      }
    }

    setSavedPaymentMethods(nextCards);
    setSavedPaymentMethod(maskedRecord);
    setCardNumberInput('');
    setCardCvcInput('');
    setCardFormError('');
    setCardDeleteNotice('');
    setIsEditingCard(false);
    setEditingCardId(null);
    setCardSavedNotice(
      cardEditMode === 'add'
        ? isEn
          ? 'Credit card saved for USA Voyager.'
          : 'Tarjeta guardada para USA Voyager.'
        : isEn
          ? 'Card updated for USA Voyager.'
          : 'Tarjeta actualizada para USA Voyager.'
    );
    window.setTimeout(() => setCardSavedNotice(''), 4000);
  };

  const handleSelectActiveCard = (card: SavedPaymentMethodRecord) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_saved_payment_method', JSON.stringify(card));
      } catch {
        // ignore
      }
    }
    setSavedPaymentMethod(card);
    setCardSavedNotice(isEn ? 'Active card updated.' : 'Tarjeta activa actualizada.');
    window.setTimeout(() => setCardSavedNotice(''), 3000);
  };

  const [cardDeleteNotice, setCardDeleteNotice] = useState<string>('');

  const handleDeleteCard = (cardId: string) => {
    if (savedPaymentMethods.length <= 1) {
      setCardDeleteNotice(
        isEn
          ? 'You cannot delete your only card on file. You must add a new card first; otherwise your service will be cancelled.'
          : 'No puedes borrar tu única tarjeta registrada. Debes agregar una nueva tarjeta primero; de lo contrario, tu servicio será cancelado.'
      );
      return;
    }

    setCardDeleteNotice('');
    const nextCards = savedPaymentMethods.filter((c) => c.id !== cardId);
    const nextActive =
      savedPaymentMethod?.id === cardId ? nextCards[0] || null : savedPaymentMethod;

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('voyager_saved_payment_methods', JSON.stringify(nextCards));
        if (nextActive) {
          localStorage.setItem('voyager_saved_payment_method', JSON.stringify(nextActive));
        } else {
          localStorage.removeItem('voyager_saved_payment_method');
        }
      } catch {
        // ignore
      }
    }
    setSavedPaymentMethods(nextCards);
    setSavedPaymentMethod(nextActive);
  };

  const [agreements, setAgreements] = useState<CommercialRequirementsAgreements>(() =>
    readCommercialAgreements()
  );
  const [membershipSelection, setMembershipSelection] = useState<CustomMembershipSelection>(() =>
    readCustomMembershipDraft()
  );
  const [currencyMenuOpen, setCurrencyMenuOpen] = useState(false);
  const [isVoiceConsulting, setIsVoiceConsulting] = useState(false);
  const currencyDropdownRef = useRef<HTMLDivElement | null>(null);
  const voicePulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleMembershipUpdated = (event: Event) => {
      const detail = (event as CustomEvent<CustomMembershipUpdateDetail>).detail;
      if (detail?.selection) {
        setMembershipSelection(detail.selection);
      } else {
        setMembershipSelection(readCustomMembershipDraft());
      }
    };
    const handleAgreementsUpdated = (event: Event) => {
      const customEvt = event as CustomEvent<CommercialRequirementsAgreements>;
      if (customEvt.detail) {
        setAgreements(customEvt.detail);
      } else {
        setAgreements(readCommercialAgreements());
      }
    };
    const handleStorage = (evt: StorageEvent) => {
      if (evt.key === 'voyager_commercial_agreements_v1') {
        setAgreements(readCommercialAgreements());
      }
    };
    const handleCalculatorReset = (event: Event) => {
      const detail = (event as CustomEvent<MembershipCalculatorResetDetail>).detail;
      if (detail?.draftDetail?.selection) {
        setMembershipSelection(detail.draftDetail.selection);
      } else {
        setMembershipSelection(readCustomMembershipDraft());
      }
      if (detail?.agreements) {
        setAgreements(detail.agreements);
      } else {
        setAgreements(readCommercialAgreements());
      }
      setHasCreatedPlanTab(false);
      setActiveTab((prev) => (prev === 'agreements' ? 'membership' : prev));
    };
    window.addEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleMembershipUpdated);
    window.addEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdated);
    window.addEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(VOYAGER_CUSTOM_MEMBERSHIP_UPDATED_EVENT, handleMembershipUpdated);
      window.removeEventListener(VOYAGER_COMMERCIAL_AGREEMENTS_EVENT, handleAgreementsUpdated);
      window.removeEventListener(VOYAGER_MEMBERSHIP_CALCULATOR_RESET_EVENT, handleCalculatorReset);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    if (!currencyMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        currencyDropdownRef.current &&
        !currencyDropdownRef.current.contains(e.target as Node)
      ) {
        setCurrencyMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCurrencyMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [currencyMenuOpen]);

  useEffect(() => {
    return () => {
      if (voicePulseTimerRef.current) {
        window.clearTimeout(voicePulseTimerRef.current);
      }
    };
  }, []);

  const activeCurrencySpec = useMemo(
    () => resolveMembershipCurrency(membershipSelection.currency, MEMBERSHIP_ADMIN_PRICING_CONFIG),
    [membershipSelection.currency]
  );

  const handleCurrencyChange = useCallback((code: MembershipCurrencyCode) => {
    const detail = saveCustomMembershipDraft({ currency: code }, { source: 'user' });
    setMembershipSelection(detail.selection);
    syncSelectionIntoCommercialAgreements(detail.selection, 'user');
    setCurrencyMenuOpen(false);
  }, []);

  const handleStartMembershipVoiceConsultation = useCallback(() => {
    if (isVoiceConsulting) {
      setIsVoiceConsulting(false);
      onStopVoyagerAudio?.();
      return;
    }
    setIsVoiceConsulting(true);
    if (voicePulseTimerRef.current) {
      window.clearTimeout(voicePulseTimerRef.current);
    }
    voicePulseTimerRef.current = window.setTimeout(() => {
      setIsVoiceConsulting(false);
    }, 9000);

    const latestSelection = readCustomMembershipDraft();
    const breakdown = calculateCustomMembershipPrice(
      latestSelection,
      MEMBERSHIP_ADMIN_PRICING_CONFIG
    );
    const prompt = buildCustomMembershipConsultationPrompt(
      latestSelection,
      breakdown,
      selectedLang
    );
    onAskVoyager(prompt);
  }, [isVoiceConsulting, onAskVoyager, onStopVoyagerAudio, selectedLang]);

  const handleExplainCreditCards = () => {
    onStopVoyagerAudio?.();
    const prompt = isEn
      ? `[AUTO_SYSTEM: EXPLAIN CREDIT CARDS TAB]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
Briefly explain in 2-3 friendly sentences how to manage saved credit cards in USA Voyager: adding a card, choosing the active card, updating billing details, and noting that only masked non-sensitive metadata is stored in this demo environment. Speak aloud in your official Voyager voice only.`
      : `[AUTO_SYSTEM: EXPLICAR PESTAÑA TARJETAS DE CRÉDITO]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
Explica brevemente en 2 o 3 oraciones claras cómo administrar las tarjetas de crédito registradas en USA Voyager: agregar o editar una tarjeta, elegir la tarjeta activa y confirmar que en modo piloto no se realizan cobros reales y solo se conservan datos enmascarados. Habla en voz alta únicamente con tu voz oficial de Voyager.`;
    onAskVoyager(prompt);
  };

  const handleExplainBills = () => {
    onStopVoyagerAudio?.();
    const prompt = isEn
      ? `[AUTO_SYSTEM: EXPLAIN INVOICES TAB]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
Briefly explain in 2-3 friendly sentences how to review monthly USA Voyager invoices, open the official invoice detail view, and print or save a copy. Speak aloud in your official Voyager voice only.`
      : `[AUTO_SYSTEM: EXPLICAR PESTAÑA FACTURAS]
[NON_BILLABLE_SUPPORT_SESSION: DO_NOT_DEDUCT_PRACTICE_ALLOWANCE]
Explica brevemente en 2 o 3 oraciones claras cómo consultar el historial mensual de facturas de USA Voyager, abrir el detalle oficial de cada folio e imprimir o guardar una copia. Habla en voz alta únicamente con tu voz oficial de Voyager.`;
    onAskVoyager(prompt);
  };

  const BILLS_PER_PAGE = 4;
  const totalBillsPages = Math.max(1, Math.ceil(monthlyBills.length / BILLS_PER_PAGE));
  const safeBillsPage = Math.min(billsPage, totalBillsPages);
  const paginatedBills = monthlyBills.slice(
    (safeBillsPage - 1) * BILLS_PER_PAGE,
    safeBillsPage * BILLS_PER_PAGE
  );
  const selectedBill = selectedBillId
    ? monthlyBills.find((b) => b.id === selectedBillId) || null
    : null;

  const handleStartPlanTab = useCallback(() => {
    setHasCreatedPlanTab(true);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(VOYAGER_PLAN_TAB_CREATED_KEY, '1');
      } catch {
        // ignore
      }
    }
    setActiveTab('agreements');
  }, []);

  const handleConfirmDemoPaymentAndOpenInvoice = useCallback(async () => {
    if (isProcessingPayment) return;
    setIsProcessingPayment(true);
    try {
      const latestSelection = readCustomMembershipDraft();
      const breakdown = calculateCustomMembershipPrice(
        latestSelection,
        MEMBERSHIP_ADMIN_PRICING_CONFIG
      );
      const now = new Date();
      const monthsEn = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];
      const monthsEs = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
      ];
      const mIdx = now.getMonth();
      const yr = now.getFullYear();
      const day = now.getDate();
      const cycleLabelEn =
        latestSelection.billingCycle === 'annual'
          ? 'Annual Custom Plan (Demo)'
          : latestSelection.billingCycle === 'semiannual'
            ? 'Semiannual Custom Plan (Demo)'
            : 'Monthly Custom Plan (Demo)';
      const cycleLabelEs =
        latestSelection.billingCycle === 'annual'
          ? 'Plan Personalizado Anual (Demo)'
          : latestSelection.billingCycle === 'semiannual'
            ? 'Plan Personalizado Semestral (Demo)'
            : 'Plan Personalizado Mensual (Demo)';

      const activeCard = savedPaymentMethod || savedPaymentMethods[0] || null;
      const cardBrand = activeCard?.brand || 'Visa';
      const cardLast4 = activeCard?.last4 || '4242';
      const cardLabel = `${cardBrand} •••• ${cardLast4}`;
      const studentEmail = activeCard?.billingEmail || resolvedUser.email;
      const studentFullName = activeCard?.cardholderName || resolvedUser.fullName;

      const newInvoice: MonthlyBillRecord = {
        id: `bill-demo-${Date.now()}`,
        invoiceNumber: `VOY-${yr}-${String(mIdx + 1).padStart(2, '0')}${String(day).padStart(2, '0')}`,
        periodEn: `${monthsEn[mIdx]} ${yr}`,
        periodEs: `${monthsEs[mIdx]} ${yr}`,
        billingDateEn: `${monthsEn[mIdx].slice(0, 3)} ${day}, ${yr}`,
        billingDateEs: `${day} ${monthsEs[mIdx].slice(0, 3).toLowerCase()} ${yr}`,
        planNameEn: cycleLabelEn,
        planNameEs: cycleLabelEs,
        amount: breakdown.activeAmountUsd,
        cardLabel,
        status: 'paid',
        recipient: 'USA Voyager',
        billingEmail: studentEmail,
      };

      setMonthlyBills((prev) => {
        const next = [newInvoice, ...prev];
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem('voyager_monthly_bills', JSON.stringify(next));
          } catch {
            // ignore
          }
        }
        return next;
      });

      // Record Membership available hours ("Horario disponible") and agreed schedules on the Calendar
      // ONLY NOW that the membership payment has gone through.
      const committed = commitMembershipAvailabilityToCalendar({
        selectedLang,
        studentStorageKey: studentEmail || resolvedUser.email || resolvedUser.fullName,
        confirmationId: newInvoice.invoiceNumber,
      });
      setAgreements(committed.agreements);

      const dispatchResult = await dispatchMembershipPaymentNotifications({
        bill: newInvoice,
        studentName: studentFullName,
        studentEmail,
        cardBrand,
        cardLast4,
        selection: latestSelection,
        breakdown,
        selectedLang,
      });

      setPaymentNotification(dispatchResult);
      setBillsPage(1);
      setSelectedBillId(newInvoice.id);
      setActiveTab('bills');
    } finally {
      setIsProcessingPayment(false);
    }
  }, [
    isProcessingPayment,
    resolvedUser.email,
    resolvedUser.fullName,
    savedPaymentMethod,
    savedPaymentMethods,
    selectedLang,
  ]);

  const isProposalMode = useMemo(() => hasActiveProposalCondition(agreements), [agreements]);

  const folderTabs: Array<{ id: MembershipFolderTab; label: string }> = [
    { id: 'membership', label: isEn ? 'Membership' : 'Membresía' },
    ...(hasCreatedPlanTab
      ? [
          {
            id: 'agreements' as const,
            label: isProposalMode
              ? isEn
                ? 'Proposal'
                : 'Propuesta'
              : isEn
                ? 'Agreements'
                : 'Acuerdos',
          },
        ]
      : []),
    { id: 'creditCards', label: isEn ? 'Payment' : 'Pago' },
    ...(hasEstablishedCard
      ? [{ id: 'bills' as const, label: isEn ? 'Invoices' : 'Facturas' }]
      : []),
  ];

  const activeTabIdx = Math.max(
    0,
    folderTabs.findIndex((t) => t.id === activeTab)
  );

  return (
    <div
      id="voyager-membership-workspace"
      data-testid="membership-panel-workspace"
      className={`flex-1 flex flex-col ${
        isDarkMode ? 'bg-[#0B1832] text-slate-100' : 'bg-white text-[#231d17]'
      } h-full overflow-hidden animate-fade-in font-sans`}
    >
      <div className="flex-1 overflow-y-auto px-0 pt-2 pb-6 flex flex-col min-h-0 no-scrollbar">
        <div id="voyager-payments-index-card" className="w-full min-w-0 font-sans text-left">
          {/* Header Strip OUTSIDE & ABOVE the Index Card */}
          {activeTab === 'membership' && (
            <div
              data-testid="membership-outside-header"
              className="px-4 sm:px-6 md:px-7 mb-4 sm:mb-5 text-left"
            >
              <div className="min-w-0 text-left">
                <h3 className="text-[19px] sm:text-[21px] font-bold text-[#162946] leading-snug tracking-[-0.01em] text-left">
                  <button
                    type="button"
                    onClick={handleStartMembershipVoiceConsultation}
                    className="bg-transparent border-0 p-0 m-0 text-left font-bold text-[#162946] hover:opacity-80 transition-opacity cursor-pointer outline-none"
                  >
                    {isEn ? 'Customize your membership plan' : 'Personaliza tu plan de membresía'}
                  </button>
                </h3>
                <p
                  data-testid="membership-integrated-intro"
                  className="mt-1 text-[13.5px] font-normal text-[#1E2E47] leading-[1.35] text-left"
                >
                  {isEn
                    ? 'Talk with Voyager and build a plan that fits your budget, your time, and your goals. Includes an English assessment and one free monthly hour with Voyager.'
                    : 'Habla con Voyager y crea un plan que se ajuste a tu presupuesto, tu tiempo y tus metas. Incluye un diagnóstico de inglés y una hora mensual gratuita con Voyager.'}
                </p>
                <p
                  data-testid="membership-buying-steps-explainer"
                  className="mt-1 text-[13.5px] font-normal text-[#595959] leading-[1.35] text-left"
                >
                  {isEn
                    ? 'Customize your membership, review your agreements, choose your payment method, and receive your invoice.'
                    : 'Configura tu membresía, revisa tus acuerdos, elige tu método de pago y recibe tu factura.'}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'agreements' && (
            <div className="px-4 sm:px-6 md:px-7 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 mb-4 sm:mb-5 text-left">
              <div className="flex items-start gap-2.5 min-w-0 text-left">
                <button
                  type="button"
                  onClick={handleStartMembershipVoiceConsultation}
                  title={
                    isEn
                      ? 'Talk with Voyager about your plan requirements and agreements'
                      : 'Habla con Voyager sobre los requisitos y acuerdos de tu plan'
                  }
                  aria-label={
                    isEn
                      ? 'Talk with Voyager about your plan requirements and agreements'
                      : 'Habla con Voyager sobre los requisitos y acuerdos de tu plan'
                  }
                  className="mt-[3px] p-0 bg-transparent border-0 text-[#162946] hover:opacity-75 transition-opacity cursor-pointer shrink-0 outline-none"
                >
                  <Volume2 className="w-[20px] h-[20px] sm:w-[22px] sm:h-[22px]" strokeWidth={1.85} />
                </button>
                <div className="min-w-0 text-left">
                  <h3 className="text-[19px] sm:text-[21px] font-bold text-[#162946] leading-snug tracking-[-0.01em] text-left">
                    {isProposalMode
                      ? isEn
                        ? 'Proposal'
                        : 'Propuesta'
                      : isEn
                        ? 'Requirements & agreements'
                        : 'Requisitos y acuerdos'}{' '}
                    <span className="font-semibold text-[#595959]">(Demo)</span>
                  </h3>
                  <p className="mt-1 text-[13.5px] sm:text-[14.5px] font-normal text-[#1E2E47] leading-relaxed text-left">
                    {isProposalMode
                      ? isEn
                        ? 'Your proposal remains saved until pending conditions are resolved and accepted as an agreement.'
                        : 'Tu propuesta se guarda hasta que se resuelvan las condiciones pendientes y se convierta en acuerdo.'
                      : isEn
                        ? 'Review your personalized plan summary. Ask Voyager verbally to adjust any detail.'
                        : 'Revisa el resumen de tu plan personalizado. Pide verbalmente a Voyager cualquier ajuste.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'creditCards' && (
            <div className="px-4 sm:px-6 md:px-7 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 mb-4 sm:mb-5 text-left">
              <div className="flex items-start gap-2.5 min-w-0 text-left">
                <button
                  type="button"
                  onClick={handleExplainCreditCards}
                  title={
                    isEn
                      ? 'Talk with Voyager about your payment methods'
                      : 'Habla con Voyager sobre tu método de pago'
                  }
                  aria-label={
                    isEn
                      ? 'Talk with Voyager about your payment methods'
                      : 'Habla con Voyager sobre tu método de pago'
                  }
                  className="mt-[3px] p-0 bg-transparent border-0 text-[#162946] hover:opacity-75 transition-opacity cursor-pointer shrink-0 outline-none"
                >
                  <Volume2 className="w-[20px] h-[20px] sm:w-[22px] sm:h-[22px]" strokeWidth={1.85} />
                </button>
                <div className="min-w-0 text-left">
                  <h3
                    data-testid="payment-tab-heading"
                    className="text-[19px] sm:text-[21px] font-bold text-[#162946] leading-snug tracking-[-0.01em] text-left"
                  >
                    {isEn ? 'Payment' : 'Pago'}{' '}
                    <span className="font-semibold text-[#595959]">(Demo)</span>
                  </h3>
                  <p className="mt-1 text-[13.5px] sm:text-[14.5px] font-normal text-[#1E2E47] leading-relaxed text-left">
                    {isEn
                      ? 'Choose or add your payment method to complete your membership. Pilot mode — no real charges are processed.'
                      : 'Elige o agrega tu método de pago para completar tu membresía. Modo piloto — sin cobros reales.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'bills' && (
            <div className="px-4 sm:px-6 md:px-7 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 mb-4 sm:mb-5 text-left">
              <div className="flex items-start gap-2.5 min-w-0 text-left">
                <button
                  type="button"
                  onClick={handleExplainBills}
                  title={
                    isEn
                      ? 'Talk with Voyager about your invoices'
                      : 'Habla con Voyager sobre tus facturas'
                  }
                  aria-label={
                    isEn
                      ? 'Talk with Voyager about your invoices'
                      : 'Habla con Voyager sobre tus facturas'
                  }
                  className="mt-[3px] p-0 bg-transparent border-0 text-[#162946] hover:opacity-75 transition-opacity cursor-pointer shrink-0 outline-none"
                >
                  <Volume2 className="w-[20px] h-[20px] sm:w-[22px] sm:h-[22px]" strokeWidth={1.85} />
                </button>
                <div className="min-w-0 text-left">
                  <h3
                    data-testid="invoices-tab-heading"
                    className="text-[19px] sm:text-[21px] font-bold text-[#162946] leading-snug tracking-[-0.01em] text-left"
                  >
                    {isEn ? 'Invoices' : 'Facturas'}{' '}
                    <span className="font-semibold text-[#595959]">(Demo)</span>
                  </h3>
                  <p className="mt-1 text-[13.5px] sm:text-[14.5px] font-normal text-[#1E2E47] leading-relaxed text-left">
                    {isEn
                      ? 'Review and print your monthly USA Voyager membership statements.'
                      : 'Consulta, revisa e imprime tu historial de facturas mensuales de USA Voyager.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* VINTAGE INDEX-CARD TABS (Exact concave-flare shape matching Información Personal) */}
          <div className="w-full min-w-0">
            <div
              role="tablist"
              aria-label={isEn ? 'Membership & Billing Tabs' : 'Pestañas de Membresía y Facturación'}
              className="w-full flex items-end relative pt-2 px-[14px] sm:px-[15px] z-10 overflow-x-auto sm:overflow-visible max-w-full"
            >
              <div className="flex items-end gap-1 sm:gap-2 relative max-w-full">
                {folderTabs.map((tab, idx) => {
                  const isActive = activeTab === tab.id;
                  const isCompleted = idx < activeTabIdx;
                  const stepNumber = idx + 1;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`membership-folder-tab-${tab.id}`}
                      onClick={() => {
                        setActiveTab(tab.id);
                        if (tab.id !== 'bills') setSelectedBillId(null);
                      }}
                      className={`group relative h-[58px] sm:h-[64px] px-3.5 sm:px-5 min-w-0 flex-initial flex flex-col items-center justify-center cursor-pointer transition-colors select-none outline-none focus-visible:ring-2 focus-visible:ring-[#162946]/35 ${
                        isActive
                          ? 'bg-[var(--index-card-bg)] text-[var(--index-card-bg)] z-30 rounded-t-[14px] sm:rounded-t-[18px] -mb-[2px] after:content-[\'\'] after:absolute after:-bottom-[3px] after:left-0 after:right-0 after:h-[5px] after:bg-[var(--index-card-bg)] after:z-30'
                          : 'bg-[var(--index-card-tab-inactive)] hover:bg-[var(--index-card-tab-hover)] text-[var(--index-card-tab-inactive)] hover:text-[var(--index-card-tab-hover)] rounded-t-[14px] sm:rounded-t-[18px] z-10'
                      }`}
                    >
                      {/* Left Concave Flare / Inverted Fillet (Vintage filing index-card tab) */}
                      {idx > 0 && (
                        <svg
                          className="absolute -left-[14px] sm:-left-[15px] bottom-0 w-[14px] sm:w-[15px] h-[14px] sm:h-[15px] pointer-events-none overflow-visible transition-colors"
                          viewBox="0 0 16 16"
                          fill="currentColor"
                        >
                          <path d="M 16 0 L 16 16.5 L 0 16.5 Q 16 16.5 16 0 Z" />
                        </svg>
                      )}

                      {/* Right Concave Flare / Inverted Fillet */}
                      <svg
                        className="absolute -right-[14px] sm:-right-[15px] bottom-0 w-[14px] sm:w-[15px] h-[14px] sm:h-[15px] pointer-events-none overflow-visible transition-colors"
                        viewBox="0 0 16 16"
                        fill="currentColor"
                      >
                        <path d="M 0 0 L 0 16.5 L 16 16.5 Q 0 16.5 0 0 Z" />
                      </svg>

                      <div className="inline-flex flex-col items-center justify-center max-w-full px-0.5 leading-tight w-full">
                        <span
                          className={`text-[13.5px] sm:text-[15px] md:text-[16px] font-semibold leading-none text-center whitespace-nowrap ${
                            isActive ? 'text-[#1F1A14]' : 'text-[#221D17] group-hover:text-black'
                          }`}
                        >
                          {tab.label}
                        </span>

                        {/* Active Stage Indicator: no numbers; filled circle arrow moves along process and becomes checkmark on Facturas */}
                        <div
                          data-testid={`membership-step-indicator-${tab.id}`}
                          className="relative w-full h-[20px] flex items-center justify-center mt-1.5"
                        >
                          {isActive && (
                            <span
                              data-testid={
                                tab.id === 'bills'
                                  ? 'membership-active-stage-check-bills'
                                  : `membership-active-stage-arrow-${tab.id}`
                              }
                              className="w-[20px] h-[20px] rounded-full bg-[#DC2626] text-white inline-flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              {tab.id === 'bills' ? (
                                <Check className="w-[12px] h-[12px]" strokeWidth={3.4} />
                              ) : (
                                <ArrowRight className="w-[12px] h-[12px]" strokeWidth={3.4} />
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Main IndexCard Body */}
            <div className="bg-[var(--index-card-bg)] rounded-b-[24px] sm:rounded-b-[28px] rounded-t-[14px] sm:rounded-t-[18px] p-4 sm:p-6 md:p-7 shadow-xs relative z-0 transition-colors duration-500 ease-out">
              {/* TAB 1: MEMBRESÍA */}
              {activeTab === 'membership' && (
                <CustomMembershipBuilder
                  selectedLang={selectedLang}
                  onAskVoyager={onAskVoyager}
                  onStopVoyagerAudio={onStopVoyagerAudio}
                  embeddedInFolder={true}
                  hideHeader={true}
                  onStartPlan={handleStartPlanTab}
                />
              )}

              {/* TAB 2 (DYNAMICALLY CREATED ON "EMPIEZA"): REQUISITOS Y ACUERDOS */}
              {activeTab === 'agreements' && (
                <div data-testid="membership-agreements-panel" className="w-full text-left">
                  <RequirementsAgreementsBubble
                    selectedLang={selectedLang}
                    onAskVoyager={onAskVoyager}
                    onStopVoyagerAudio={onStopVoyagerAudio}
                    embeddedInTab={true}
                    onProceedToPayment={() => setActiveTab('creditCards')}
                  />
                </div>
              )}

              {/* TAB 2: TARJETAS DE CRÉDITO */}
              {activeTab === 'creditCards' && (
                <div data-testid="membership-credit-cards-panel" className="w-full text-left">
                  {/* Inner White Card */}
                  <div className="w-full bg-white rounded-[16px] px-6 sm:px-8 py-6 sm:py-7 text-left space-y-5">
                  {cardSavedNotice && (
                    <div className="text-[13.5px] font-semibold text-[#059669]">
                      {cardSavedNotice}
                    </div>
                  )}

                  {cardDeleteNotice && !isEditingCard && (
                    <div
                      data-testid="payment-sole-card-delete-notice"
                      role="alert"
                      className="flex items-start gap-2.5 text-[13px] font-normal text-[#991B1B] leading-snug text-left"
                    >
                      <AlertTriangle
                        className="w-[17px] h-[17px] text-[#DC2626] shrink-0 mt-[1px]"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <p className="m-0 font-normal text-[#991B1B]">{cardDeleteNotice}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setCardDeleteNotice('');
                            openCardEditor('add');
                          }}
                          className="text-[12.5px] font-semibold text-[#0D224A] underline hover:opacity-75 bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {isEn ? 'Add a new card' : 'Agregar una nueva tarjeta'}
                        </button>
                      </div>
                    </div>
                  )}

                  {isEditingCard ? (
                    <form onSubmit={handleSaveCard} className="space-y-4 text-left max-w-xl">
                      <div className="border-b border-[#E5EAF2] pb-3">
                        <h4 className="text-[16px] font-bold text-[#162946]">
                          {cardEditMode === 'add'
                            ? isEn
                              ? 'Add credit or debit card'
                              : 'Agregar tarjeta de crédito o débito'
                            : isEn
                              ? 'Update card details'
                              : 'Actualizar datos de tarjeta'}
                        </h4>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959] mb-1">
                            {isEn ? 'Cardholder name' : 'Nombre del titular'}
                          </label>
                          <input
                            type="text"
                            value={cardHolderInput}
                            onChange={(e) => setCardHolderInput(e.target.value)}
                            placeholder={isEn ? 'Full name on card' : 'Nombre en la tarjeta'}
                            className="w-full h-[40px] px-3 rounded-[10px] border border-black text-[14px] text-[#162946] focus:outline-none focus:border-black"
                          />
                        </div>

                        <div>
                          <label className="block text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959] mb-1">
                            {isEn ? 'Billing email' : 'Correo de facturación'}
                          </label>
                          <input
                            type="email"
                            value={cardEmailInput}
                            onChange={(e) => setCardEmailInput(e.target.value)}
                            placeholder="nombre@correo.com"
                            className="w-full h-[40px] px-3 rounded-[10px] border border-black text-[14px] text-[#162946] focus:outline-none focus:border-black"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959] mb-1">
                          {isEn ? 'Billing address' : 'Dirección'}
                        </label>
                        <input
                          type="text"
                          data-testid="card-billing-address-input"
                          value={cardAddressInput}
                          onChange={(e) => setCardAddressInput(e.target.value)}
                          placeholder={
                            isEn ? 'Street, city, state / country' : 'Calle, ciudad, estado / país'
                          }
                          className="w-full h-[40px] px-3 rounded-[10px] border border-black text-[14px] text-[#162946] focus:outline-none focus:border-black"
                        />
                      </div>

                      <div>
                        <label className="block text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959] mb-1">
                          {isEn ? 'Card number' : 'Número de tarjeta'}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={cardNumberInput}
                          onChange={(e) => setCardNumberInput(formatCardNumberDisplay(e.target.value))}
                          placeholder="4242 4242 4242 4242"
                          className="w-full h-[40px] px-3 rounded-[10px] border border-black text-[14px] text-[#162946] tracking-wider focus:outline-none focus:border-black"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959] mb-1">
                            {isEn ? 'Expiry' : 'Vencimiento'}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={cardExpiryInput}
                            onChange={(e) => setCardExpiryInput(formatExpiryInput(e.target.value))}
                            placeholder="08/29"
                            className="w-full h-[40px] px-3 rounded-[10px] border border-black text-[14px] text-[#162946] focus:outline-none focus:border-black"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959] mb-1">
                            CVC
                          </label>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={4}
                            value={cardCvcInput}
                            onChange={(e) =>
                              setCardCvcInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                            }
                            placeholder="123"
                            className="w-full h-[40px] px-3 rounded-[10px] border border-black text-[14px] text-[#162946] focus:outline-none focus:border-black"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-bold uppercase tracking-[0.03em] text-[#595959] mb-1">
                            {isEn ? 'ZIP code' : 'C.P.'}
                          </label>
                          <input
                            type="text"
                            value={cardZipInput}
                            onChange={(e) => setCardZipInput(e.target.value.slice(0, 10))}
                            placeholder="10001"
                            className="w-full h-[40px] px-3 rounded-[10px] border border-black text-[14px] text-[#162946] focus:outline-none focus:border-black"
                          />
                        </div>
                      </div>

                      {cardFormError && (
                        <p className="text-[13px] font-semibold text-[#DC2626]">{cardFormError}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 pt-2">
                        <button
                          type="submit"
                          data-testid="card-form-save-btn"
                          className="h-[42px] px-7 rounded-full bg-[#E5B936] hover:bg-[#D4A728] text-[#0D224A] text-[14px] font-bold cursor-pointer transition-colors"
                        >
                          {isEn ? 'Save' : 'Guardar'}
                        </button>
                        {hasEstablishedCard && (
                          <button
                            type="button"
                            onClick={cancelCardEditor}
                            className="h-[42px] px-5 rounded-full border border-[#162946] text-[#162946] hover:bg-[#F5F7FA] text-[14px] font-medium cursor-pointer transition-colors"
                          >
                            {isEn ? 'Cancel' : 'Cancelar'}
                          </button>
                        )}
                      </div>
                    </form>
                  ) : savedPaymentMethods.length === 0 ? (
                    <div className="py-6 text-left space-y-3">
                      <p className="text-[14.5px] text-[#595959]">
                        {isEn
                          ? 'You do not have any saved credit cards yet.'
                          : 'Aún no tienes tarjetas de crédito registradas.'}
                      </p>
                      <button
                        type="button"
                        data-testid="payment-add-card-btn"
                        onClick={() => openCardEditor('add')}
                        className="inline-flex items-center gap-2 bg-transparent border-0 p-0 text-[14.5px] font-semibold text-[#162946] hover:opacity-80 cursor-pointer transition-opacity"
                      >
                        <span>{isEn ? 'Add card' : 'Añadir tarjeta'}</span>
                        <span className="w-[28px] h-[28px] rounded-full border-[1.75px] border-[#162946] text-[#162946] inline-flex items-center justify-center shrink-0">
                          <Plus className="w-[15px] h-[15px]" strokeWidth={2.5} />
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {savedPaymentMethods.map((card, cardIdx) => {
                        const isActiveCard = savedPaymentMethod?.id === card.id;
                        const brandUpper = card.brand.toUpperCase();
                        return (
                          <div
                            key={card.id}
                            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5"
                          >
                            {/* 2. Realistic Editorial Credit Card Visual */}
                            <div className="w-full max-w-[332px] min-w-0">
                              <div
                                data-testid={`payment-credit-card-visual-${card.id}`}
                                onClick={() => !isActiveCard && handleSelectActiveCard(card)}
                                className={`relative w-full aspect-[1.586/1] rounded-[16px] p-5 text-white flex flex-col justify-between overflow-hidden select-none transition-all ${
                                  isActiveCard
                                    ? 'bg-gradient-to-br from-[#0D224A] via-[#16346B] to-[#0A1A38] ring-2 ring-[#0D224A]/20'
                                    : 'bg-gradient-to-br from-[#2C3A52] via-[#3A4A65] to-[#232F44] cursor-pointer hover:brightness-105'
                                }`}
                              >
                                {/* Subtle metallic card sheen */}
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute -top-12 -right-12 w-40 h-40 rounded-full bg-white/[0.06]"
                                />
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute -bottom-16 -left-10 w-44 h-44 rounded-full bg-[#D4AF37]/[0.08]"
                                />

                                {/* Card Top Row: EMV Metallic Chip + Brand + Active Check */}
                                <div className="relative z-10 flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2.5">
                                    {/* EMV Gold Chip SVG */}
                                    <svg
                                      width="36"
                                      height="26"
                                      viewBox="0 0 36 26"
                                      fill="none"
                                      aria-hidden="true"
                                      className="shrink-0"
                                    >
                                      <rect
                                        x="0.5"
                                        y="0.5"
                                        width="35"
                                        height="25"
                                        rx="4.5"
                                        fill="#E2C374"
                                        stroke="#C7A24E"
                                      />
                                      <line x1="12" y1="1" x2="12" y2="25" stroke="#B68F3A" strokeWidth="1" />
                                      <line x1="24" y1="1" x2="24" y2="25" stroke="#B68F3A" strokeWidth="1" />
                                      <line x1="1" y1="9" x2="12" y2="9" stroke="#B68F3A" strokeWidth="1" />
                                      <line x1="1" y1="17" x2="12" y2="17" stroke="#B68F3A" strokeWidth="1" />
                                      <line x1="24" y1="9" x2="35" y2="9" stroke="#B68F3A" strokeWidth="1" />
                                      <line x1="24" y1="17" x2="35" y2="17" stroke="#B68F3A" strokeWidth="1" />
                                    </svg>

                                    {isActiveCard && (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6EE7B7]">
                                        <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                                        {isEn ? 'Active' : 'Activa'}
                                      </span>
                                    )}
                                  </div>

                                  <div className="text-[15px] font-extrabold italic tracking-[0.08em] text-white/95">
                                    {brandUpper}
                                  </div>
                                </div>

                                {/* Card Middle Row: Masked Number */}
                                <div className="relative z-10 text-[18px] sm:text-[19px] font-semibold tracking-[0.16em] text-white/95 [font-variant-numeric:lining-nums_tabular-nums]">
                                  •••• •••• •••• {card.last4}
                                </div>

                                {/* Card Bottom Row: Cardholder Name + Expiry */}
                                <div className="relative z-10 flex items-end justify-between gap-3">
                                  <div className="min-w-0">
                                    <div className="text-[9px] uppercase tracking-[0.12em] text-white/60">
                                      {isEn ? 'Cardholder' : 'Titular'}
                                    </div>
                                    <div className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-white truncate">
                                      {card.cardholderName}
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0 [font-variant-numeric:lining-nums_tabular-nums]">
                                    <div className="text-[9px] uppercase tracking-[0.12em] text-white/60">
                                      {isEn ? 'Expires' : 'Vence'}
                                    </div>
                                    <div className="text-[12.5px] font-semibold tracking-[0.06em] text-white">
                                      {card.expiry}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* 5. Right Side Controls: Tarjeta (+), Editar (pencil), Borrar (trash) — flush right, centered vertically */}
                            <div
                              data-testid={`payment-card-actions-${card.id}`}
                              className="flex flex-col items-end justify-center gap-3 shrink-0"
                            >
                              {cardIdx === 0 && (
                                <button
                                  type="button"
                                  data-testid="payment-add-card-btn"
                                  onClick={() => {
                                    setCardDeleteNotice('');
                                    openCardEditor('add');
                                  }}
                                  className="inline-flex items-center justify-end gap-2.5 bg-transparent border-0 p-0 text-[14px] font-semibold text-[#162946] hover:opacity-75 cursor-pointer transition-opacity"
                                >
                                  <span>{isEn ? 'Add card' : 'Añadir tarjeta'}</span>
                                  <span className="w-[28px] h-[28px] rounded-full border-[1.75px] border-[#162946] text-[#162946] inline-flex items-center justify-center shrink-0">
                                    <Plus className="w-[14px] h-[14px]" strokeWidth={2.5} aria-hidden="true" />
                                  </span>
                                </button>
                              )}

                              <button
                                type="button"
                                data-testid={`payment-edit-card-btn-${card.id}`}
                                onClick={() => {
                                  setCardDeleteNotice('');
                                  openCardEditor('edit', card);
                                }}
                                className="inline-flex items-center justify-end gap-2.5 bg-transparent border-0 p-0 text-[14px] font-semibold text-[#595959] hover:text-[#162946] cursor-pointer transition-colors"
                              >
                                <span>{isEn ? 'Edit' : 'Editar'}</span>
                                <span className="w-[28px] h-[28px] rounded-full border-[1.75px] border-[#162946] text-[#162946] inline-flex items-center justify-center shrink-0">
                                  <Pencil className="w-[13px] h-[13px]" strokeWidth={2.2} aria-hidden="true" />
                                </span>
                              </button>

                              <button
                                type="button"
                                data-testid={`payment-delete-card-btn-${card.id}`}
                                onClick={() => handleDeleteCard(card.id)}
                                title={isEn ? 'Delete card' : 'Borrar tarjeta'}
                                aria-label={isEn ? 'Delete card' : 'Borrar tarjeta'}
                                className="inline-flex items-center justify-end gap-2.5 bg-transparent border-0 p-0 text-[14px] font-semibold text-[#DC2626] hover:opacity-80 cursor-pointer transition-opacity"
                              >
                                <span>{isEn ? 'Delete' : 'Borrar'}</span>
                                <span className="w-[28px] h-[28px] rounded-full border-[1.75px] border-[#DC2626] text-[#DC2626] inline-flex items-center justify-center shrink-0">
                                  <Trash2 className="w-[13px] h-[13px]" strokeWidth={2.2} aria-hidden="true" />
                                </span>
                              </button>

                              {!isActiveCard && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectActiveCard(card)}
                                  className="text-[12.5px] font-semibold text-[#162946] hover:underline cursor-pointer bg-transparent border-0 p-0 mt-0.5"
                                >
                                  {isEn ? 'Set active' : 'Usar como activa'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {/* 7. Alternative Card Recommendation & 30-Day Expiration Notification Notice */}
                      {(() => {
                        const expiringCards = savedPaymentMethods.filter((card) => {
                          const match = /^(\d{2})\/(\d{2})$/.exec(card.expiry.trim());
                          if (!match) return false;
                          const expMonth = Number(match[1]);
                          const expYear = 2000 + Number(match[2]);
                          if (!expMonth || expMonth < 1 || expMonth > 12) return false;
                          const expiryEnd = new Date(expYear, expMonth, 0, 23, 59, 59);
                          const daysLeft = (expiryEnd.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
                          return daysLeft <= 30;
                        });
                        return (
                          <div className="space-y-2 pt-0.5 text-left">
                            {expiringCards.length > 0 && (
                              <div
                                data-testid="payment-card-expiry-alert"
                                role="alert"
                                className="flex items-start gap-2 text-[12.5px] sm:text-[13px] font-bold text-[#DC2626] leading-snug"
                              >
                                <AlertTriangle
                                  className="w-4 h-4 text-[#DC2626] shrink-0 mt-[1px]"
                                  strokeWidth={2.3}
                                  aria-hidden="true"
                                />
                                <span>
                                  {isEn
                                    ? `Notice: Your card ending in ${expiringCards[0].last4} expires soon (${expiringCards[0].expiry}). Voyager notifies the account holder 30 days before expiration so you can update or add an alternative card.`
                                    : `Aviso: Tu tarjeta terminación ${expiringCards[0].last4} está por vencer (${expiringCards[0].expiry}). Voyager notifica al titular de la cuenta 30 días antes del vencimiento para actualizarla o añadir una tarjeta alternativa.`}
                                </span>
                              </div>
                            )}
                            <div
                              data-testid="payment-backup-card-warning"
                              className="flex items-start gap-2 text-[12.5px] sm:text-[13px] font-normal text-[#1E2E47] leading-snug max-w-[540px]"
                            >
                              <WarningExclamationIcon className="w-[17px] h-[17px] shrink-0 mt-[1px]" />
                              <span>
                                {isEn
                                  ? 'We recommend having an alternative card on file to ensure uninterrupted service. If a card is about to expire, Voyager will send a notification to the account holder 30 days before expiration.'
                                  : 'Recomendamos tener una tarjeta alternativa registrada para asegurar la continuidad de tu servicio sin interrupciones. Si una tarjeta está por vencer, Voyager enviará una notificación al titular de la cuenta 30 días antes del vencimiento.'}
                              </span>
                            </div>
                          </div>
                        );
                      })()}

                      {/* 5. Bottom-Left Action Button Matching Previous Steps: Red Arrow Circle + "Autorizo pagar" */}
                      <div className="pt-1 flex items-center justify-start">
                        <button
                          type="button"
                          disabled={isProcessingPayment}
                          data-testid="payment-authorize-pay-btn"
                          onClick={handleConfirmDemoPaymentAndOpenInvoice}
                          className="group inline-flex items-center justify-start gap-2.5 bg-transparent border-0 p-0 text-left text-[#0D224A] hover:opacity-85 disabled:opacity-60 transition-opacity cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]/40 rounded"
                        >
                          <span className="w-[28px] h-[28px] rounded-full bg-[#DC2626] group-hover:bg-[#B91C1C] text-white inline-flex items-center justify-center shrink-0 transition-colors">
                            <ArrowRight className="w-[15px] h-[15px]" strokeWidth={3} aria-hidden="true" />
                          </span>
                          <span className="text-[14.5px] sm:text-[15px] font-semibold text-[#0D224A] leading-tight whitespace-nowrap">
                            {isProcessingPayment
                              ? isEn
                                ? 'Processing…'
                                : 'Procesando…'
                              : isEn
                                ? 'Authorize payment'
                                : 'Autorizo pagar'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: FACTURAS */}
            {activeTab === 'bills' && (
              <div data-testid="membership-bills-panel" className="w-full text-left space-y-4">
                {/* 6. Immediate Payment Confirmation Notification Banner */}
                {paymentNotification && (
                  <div
                    data-testid="payment-success-notification"
                    role="status"
                    className="w-full bg-[#ECFDF5] border border-[#A7F3D0] rounded-[14px] px-5 py-4 text-left flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <CheckCircle2
                        className="w-5 h-5 text-[#059669] shrink-0 mt-0.5"
                        strokeWidth={2.2}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1 text-[13px] text-[#064E3B] leading-snug">
                        <div className="font-bold text-[14px] text-[#065F46]">
                          {isEn
                            ? `Payment confirmed (Demo) · Invoice #${paymentNotification.invoiceNumber} is ready below`
                            : `Pago confirmado (Demo) · Tu factura #${paymentNotification.invoiceNumber} está lista abajo`}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[#047857]">
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                            {isEn
                              ? `Copy sent to ${paymentNotification.studentEmail}`
                              : `Copia enviada a ${paymentNotification.studentEmail}`}
                          </span>
                          <span>
                            ·{' '}
                            {isEn
                              ? `Profe (${paymentNotification.teacherName}) notified via Mensajería`
                              : `Profe (${paymentNotification.teacherName}) notificado(a) por Mensajería`}
                          </span>
                          <span>
                            ·{' '}
                            {isEn
                              ? 'Admin notified via Mensajería'
                              : 'Admin notificado por Mensajería'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPaymentNotification(null)}
                      aria-label={isEn ? 'Dismiss notification' : 'Cerrar notificación'}
                      className="p-1 text-[#047857] hover:text-[#064E3B] bg-transparent border-0 cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Inner White Card */}
                <div className="w-full bg-white rounded-[16px] px-6 sm:px-8 py-6 sm:py-7 text-left">
                  {selectedBill ? (
                    <div className="space-y-5 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5EAF2] pb-4">
                        <button
                          type="button"
                          onClick={() => setSelectedBillId(null)}
                          className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#162946] hover:opacity-75 cursor-pointer"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          <span>{isEn ? 'Back to Invoices' : 'Volver a Facturas'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex items-center gap-1.5 h-[38px] px-4 rounded-full border border-[#162946] text-[#162946] hover:bg-[#F5F7FA] text-[13px] font-semibold cursor-pointer transition-colors"
                        >
                          <Printer className="w-4 h-4" />
                          <span>{isEn ? 'Print invoice' : 'Imprimir factura'}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-baseline justify-between gap-4">
                        <div>
                          <div className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#595959]">
                            {isEn ? 'Official Invoice' : 'Factura Oficial'}
                          </div>
                          <h4 className="mt-1 text-[20px] font-bold text-[#162946]">
                            #{selectedBill.invoiceNumber}
                          </h4>
                          <p className="text-[13.5px] text-[#595959]">
                            {isEn ? selectedBill.periodEn : selectedBill.periodEs} ·{' '}
                            {isEn ? selectedBill.billingDateEn : selectedBill.billingDateEs}
                          </p>
                        </div>

                        <div className="text-left sm:text-right">
                          <div className="text-[26px] font-bold text-[#595959] leading-none">
                            ${selectedBill.amount.toFixed(2)} USD
                          </div>
                          <div
                            className={`mt-1.5 text-[13px] font-bold ${
                              selectedBill.status === 'paid'
                                ? 'text-[#16A34A]'
                                : selectedBill.status === 'failed'
                                  ? 'text-[#DC2626]'
                                  : 'text-[#B45309]'
                            }`}
                          >
                            {selectedBill.status === 'paid'
                              ? isEn
                                ? 'Paid'
                                : 'Pagada'
                              : selectedBill.status === 'failed'
                                ? isEn
                                  ? 'Payment Failed'
                                  : 'Pago fallido'
                                : isEn
                                  ? 'Pending'
                                  : 'Pendiente'}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#E5EAF2] text-[13.5px]">
                        <div>
                          <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                            {isEn ? 'Service' : 'Concepto'}
                          </div>
                          <div className="mt-0.5 font-semibold text-[#162946]">
                            {isEn ? selectedBill.planNameEn : selectedBill.planNameEs}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                            {isEn ? 'Payment method' : 'Método de pago'}
                          </div>
                          <div className="mt-0.5 text-[#222222]">{selectedBill.cardLabel}</div>
                        </div>
                        <div>
                          <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                            {isEn ? 'Billed to' : 'Facturado a'}
                          </div>
                          <div className="mt-0.5 text-[#222222]">
                            {resolvedUser.fullName} ({selectedBill.billingEmail})
                          </div>
                        </div>
                        <div>
                          <div className="text-[11.5px] font-bold uppercase tracking-[0.03em] text-[#595959]">
                            {isEn ? 'Issued by' : 'Emitido por'}
                          </div>
                          <div className="mt-0.5 text-[#222222]">{selectedBill.recipient}</div>
                        </div>
                      </div>
                    </div>
                  ) : monthlyBills.length === 0 ? (
                    <p className="text-[14.5px] text-[#595959]">
                      {isEn ? 'No invoices recorded yet.' : 'Aún no hay facturas registradas.'}
                    </p>
                  ) : (
                    <div className="space-y-4">
                      <div className="divide-y divide-black">
                        {paginatedBills.map((bill) => {
                          const isFailed = bill.status === 'failed';
                          const isPaid = bill.status === 'paid';
                          return (
                            <button
                              key={bill.id}
                              type="button"
                              onClick={() => setSelectedBillId(bill.id)}
                              className={`w-full py-3.5 first:pt-2 last:pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-left px-2.5 transition-colors cursor-pointer ${
                                isFailed
                                  ? 'bg-[#FEE2E2] hover:bg-[#FECACA]'
                                  : 'hover:bg-[#F8FAFC]'
                              }`}
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span
                                  data-testid={`invoice-status-${bill.id}`}
                                  aria-label={
                                    isPaid
                                      ? isEn
                                        ? 'Paid'
                                        : 'Pagada'
                                      : isFailed
                                        ? isEn
                                          ? 'Payment Failed'
                                          : 'Pago fallido'
                                        : isEn
                                          ? 'Pending'
                                          : 'Pendiente'
                                  }
                                  className={`w-6 h-6 rounded-full inline-flex items-center justify-center mt-0.5 shrink-0 ${
                                    isPaid
                                      ? 'bg-[#22C55E] text-white'
                                      : isFailed
                                        ? 'bg-[#DC2626] text-white'
                                        : 'bg-[#FFFF00] text-black'
                                  }`}
                                >
                                  {isFailed ? (
                                    <X className="w-3.5 h-3.5" strokeWidth={3} />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-[14.5px] font-bold text-[#162946]">
                                    {isEn ? bill.periodEn : bill.periodEs} · #{bill.invoiceNumber}
                                  </div>
                                  <div className="text-[13px] text-[#595959]">
                                    {isEn ? bill.planNameEn : bill.planNameEs} ·{' '}
                                    {isEn ? bill.billingDateEn : bill.billingDateEs} · {bill.cardLabel}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center shrink-0 pl-9 sm:pl-0">
                                <span className="text-[15px] font-bold text-[#595959]">
                                  ${bill.amount.toFixed(2)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {totalBillsPages > 1 && (
                        <div
                          data-testid="invoices-bottom-navigation"
                          className="pt-4 border-t border-black grid grid-cols-[1fr_auto_1fr] items-center gap-4 w-full"
                        >
                          <div className="flex items-center gap-2 shrink-0 justify-self-start">
                            <button
                              type="button"
                              disabled={safeBillsPage <= 1}
                              onClick={() => setBillsPage((p) => Math.max(1, p - 1))}
                              aria-label={isEn ? 'Previous invoices' : 'Facturas anteriores'}
                              title={isEn ? 'Previous invoices' : 'Facturas anteriores'}
                              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#F5F7FA] hover:bg-blue-600 border border-black hover:border-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed outline-none focus:outline-none"
                            >
                              <ChevronLeft className="w-4 h-4 stroke-[2]" />
                            </button>
                            <button
                              type="button"
                              disabled={safeBillsPage >= totalBillsPages}
                              onClick={() => setBillsPage((p) => Math.min(totalBillsPages, p + 1))}
                              aria-label={isEn ? 'Next invoices' : 'Facturas siguientes'}
                              title={isEn ? 'Next invoices' : 'Facturas siguientes'}
                              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#F5F7FA] hover:bg-blue-600 border border-black hover:border-blue-600 text-[#1F1A14] hover:text-white flex items-center justify-center active:scale-95 transition-colors duration-200 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed outline-none focus:outline-none"
                            >
                              <ChevronRight className="w-4 h-4 stroke-[2]" />
                            </button>
                          </div>

                          <div
                            className="flex items-center justify-center gap-2 justify-self-center"
                            role="tablist"
                            aria-label={isEn ? 'Invoice pages' : 'Páginas de facturas'}
                          >
                            {Array.from({ length: totalBillsPages }, (_, idx) => {
                              const pageNum = idx + 1;
                              const isActivePage = pageNum === safeBillsPage;
                              return (
                                <button
                                  key={pageNum}
                                  type="button"
                                  onClick={() => setBillsPage(pageNum)}
                                  aria-label={
                                    isEn ? `Go to page ${pageNum}` : `Ir a la página ${pageNum}`
                                  }
                                  aria-current={isActivePage ? 'page' : undefined}
                                  className={`w-2.5 h-2.5 rounded-full transition-colors cursor-pointer outline-none focus:outline-none ${
                                    isActivePage
                                      ? 'bg-blue-600'
                                      : 'bg-[#D3DAE6] hover:bg-blue-600/40'
                                  }`}
                                />
                              );
                            })}
                          </div>

                          <div aria-hidden="true" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MembershipPanel;
