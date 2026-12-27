import React, { useEffect, useState } from 'react';
import {
  useAdminRoleSim,
  SIMULATED_ROLES,
  APPROVED_PASSPORT_ROLE_HEX,
  resolvePassportRole,
  type PassportRole,
} from '../services/adminRoleSimProvider';
import { getCachedServerAuthContext, subscribeServerAuthContext, type ServerAuthContext } from '../services/firebaseAuth';

interface AdminRoleSwitcherBarProps {
  selectedLang?: 'EN' | 'ES';
  onNavigateTab?: (tab: string) => void;
  onRoleSwitch?: (role: PassportRole) => void;
  className?: string;
}

export const AdminRoleSwitcherBar: React.FC<AdminRoleSwitcherBarProps> = ({
  selectedLang = 'ES',
  onNavigateTab,
  onRoleSwitch,
  className = ''
}) => {
  const [simulatedRole, setSimulatedRole] = useAdminRoleSim();
  const [serverAuth, setServerAuth] = useState<ServerAuthContext | null>(() => getCachedServerAuthContext());

  useEffect(() => {
    return subscribeServerAuthContext((ctx) => setServerAuth(ctx));
  }, []);

  // Phase 3.1: Only the Super Administrator (Federico Sandoval) may switch between role contexts
  if (!serverAuth?.authenticated || !serverAuth.isSuperAdmin || serverAuth.role !== 'SUPER_ADMIN') {
    return null;
  }

  const isEn = selectedLang === 'EN';
  const activePassportRole = resolvePassportRole(simulatedRole);

  // Exclusively for verified Super Administrator: 3 organizational roles + separate Global Owner view
  const roleOptions: PassportRole[] = ['student', 'teacher', 'admin', 'owner'];

  const handleSelectRole = (nextRole: PassportRole) => {
    const switched = setSimulatedRole(nextRole);
    if (!switched) return;
    if (onRoleSwitch) {
      onRoleSwitch(nextRole);
      return;
    }
    if (onNavigateTab) {
      onNavigateTab(SIMULATED_ROLES[nextRole].defaultTab);
    }
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-slate-200/80">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-900">
            {isEn ? 'Role Experience' : 'Experiencia de Rol'}
          </div>
          <p className="text-[11px] text-slate-500 font-normal leading-tight mt-0.5">
            {isEn
              ? 'Switch role perspective without changing account identity or authorization.'
              : 'Cambia de rol sin alterar tu identidad ni tu autorización.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 sm:gap-5" role="tablist" aria-label={isEn ? 'Role selector' : 'Selector de rol'}>
          {roleOptions.map((roleId) => {
            const meta = SIMULATED_ROLES[roleId];
            const isActive = activePassportRole === roleId;
            const swatchHex = APPROVED_PASSPORT_ROLE_HEX[roleId];

            return (
              <button
                key={roleId}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`role-switcher-tab-${roleId}`}
                onClick={() => handleSelectRole(roleId)}
                className={`flex items-center gap-1.5 py-1 text-xs uppercase tracking-wider transition-colors cursor-pointer bg-transparent border-x-0 border-t-0 border-b-2 ${
                  isActive
                    ? 'text-slate-950 font-semibold border-slate-900'
                    : 'text-slate-500 hover:text-slate-900 font-normal border-transparent'
                }`}
                title={isEn ? meta.descriptionEn : meta.descriptionEs}
              >
                <span
                  aria-hidden="true"
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    roleId === 'owner' ? 'ring-1 ring-[#E8B931] ring-offset-1' : ''
                  }`}
                  style={{ backgroundColor: swatchHex }}
                />
                <span>{isEn ? meta.labelEn : meta.labelEs}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
