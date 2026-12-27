'use client';
import { useUser } from '@/lib/store';
import { OfficeToday } from '@/components/today-office';
import { EngineerHome, SubHome, ClientHome } from '@/components/today-others';
export default function Today() { const u = useUser(); return u.role === 'engineer' ? <EngineerHome /> : u.role === 'subcontractor' ? <SubHome /> : u.role === 'client' ? <ClientHome /> : <OfficeToday />; }
