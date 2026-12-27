import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource/noto-nastaliq-urdu/400.css';
import '@fontsource/noto-nastaliq-urdu/700.css';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = { title: { default: 'Monolith', template: '%s, Monolith' }, description: 'Track every construction order from request to payment, and pay only for what arrived.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0d0d11' };
export default function Root({ children }: { children: ReactNode }) { return <html lang="en" data-scroll-behavior="smooth"><body><Providers>{children}</Providers></body></html>; }
