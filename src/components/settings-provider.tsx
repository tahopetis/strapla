'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { DEFAULT_INSTANCE_SETTINGS, type InstanceSettings } from '@/domain/instance-settings';

/**
 * The instance settings a client component needs to render money and dates
 * (issue #131). The app layout loads them on the server and provides them here,
 * so a client component never reaches the database and every rendered amount
 * follows the same configuration as the page around it.
 */
const InstanceSettingsContext = createContext<InstanceSettings>(DEFAULT_INSTANCE_SETTINGS);

export function InstanceSettingsProvider({
  settings,
  children,
}: {
  settings: InstanceSettings;
  children: ReactNode;
}) {
  return (
    <InstanceSettingsContext.Provider value={settings}>{children}</InstanceSettingsContext.Provider>
  );
}

export function useInstanceSettings(): InstanceSettings {
  return useContext(InstanceSettingsContext);
}
