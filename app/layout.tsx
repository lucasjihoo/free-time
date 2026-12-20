import type { Metadata } from 'next';
import './globals.css';
import './mobile.css';
import './rooms.css';
import './account.css';
import './theme.css';
export const viewport = {width:'device-width',initialScale:1,viewportFit:'cover',interactiveWidget:'resizes-content'};
export const metadata: Metadata = { title: '자유시간 · 함께 채우는 하루', description: '우리의 일정과 마음이 모이는 곳, 자유시간' };
export default function Layout({children}: {children: React.ReactNode}) { return <html lang="ko"><body>{children}</body></html>; }
