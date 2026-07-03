import React, { useEffect, useRef } from 'react';
import { useScanStore } from '../store/scanStore';
import { useInstanceStore } from '../store/instanceStore';
import { useScanEngine } from '../hooks/useScanEngine';
import toast from 'react-hot-toast';

export default function GlobalObserver() {
  const { data, targetType, targetId } = useScanStore();
  const { config } = useInstanceStore();
  const { runAnalysis } = useScanEngine();
  const hasInitialized = useRef(false);

  // Auto-scan logic removed per user request so it waits for manual trigger.

  // Global SSE Webhook Listener (Moved from Scanner.jsx)
  useEffect(() => {
    const eventSource = new EventSource('/api/analysis/events');

    eventSource.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'snow_update') {
          toast.success(`Webhook received: Update on ${payload.payload.table || 'ServiceNow'}! Syncing...`);
          // Trigger a silent rescan if connected to a live instance
          if (targetType === 'full' || targetType === 'incremental') {
             runAnalysis(true, 'full');
          }
        }
      } catch (err) {
        console.error('[GlobalObserver] SSE Parse Error:', err);
      }
    };

    return () => eventSource.close();
  }, [targetType]);

  return null;
}
