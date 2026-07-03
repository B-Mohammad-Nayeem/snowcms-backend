import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const useInstanceStore = create(
  persist(
    (set, get) => ({
      config: null, // { url, username, password }
      isConnected: false,
      apps: [],
      updateSets: [],
      
      setConfig: (config) => {
        // Also sync to legacy storage for now to not break other components immediately
        if (config) {
          sessionStorage.setItem('snow_config', JSON.stringify(config));
          localStorage.setItem('snow_config', JSON.stringify(config));
        } else {
          sessionStorage.removeItem('snow_config');
          localStorage.removeItem('snow_config');
        }
        set({ config, isConnected: !!config });
      },
      
      setMetadata: (apps, updateSets) => set({ apps, updateSets }),
      
      disconnect: () => {
        sessionStorage.removeItem('snow_config');
        localStorage.removeItem('snow_config');
        set({ config: null, isConnected: false, apps: [], updateSets: [] });
      },
    }),
    {
      name: 'snow-instance-storage',
    }
  )
);
