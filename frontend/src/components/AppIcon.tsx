import React from 'react';
import { API_ORIGIN } from '../api';
import {
  Monitor,
  Terminal,
  Folder,
  Activity,
  Cpu,
  Layers,
  FileCode,
  Box,
  Compass,
  Code,
  Zap,
} from 'lucide-react';

interface AppIconProps {
  name: string;
  pid?: number;
  className?: string;
  size?: number;
}

export const AppIcon: React.FC<AppIconProps> = ({ name, pid, className = '', size = 20 }) => {
  const [imgFailed, setImgFailed] = React.useState(false);

  React.useEffect(() => {
    setImgFailed(false);
  }, [pid]);

  const lower = name.toLowerCase();

  // 0. TraceBench Core itself (Always display official high-resolution lightning bolt)
  if (lower.includes('tracebench')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        className={className}
      >
        <rect width="32" height="32" rx="8" fill="#090d16" />
        <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" stroke="#1e293b" />
        <path
          d="M17.5 4L7.5 16.5H15L14 28L24.5 15.5H17L17.5 4Z"
          fill="#38bdf8"
          stroke="#0284c7"
          strokeWidth="0.5"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // 1. Entire System
  if (lower.includes('entire system') || lower === 'system' || lower.includes('operating system')) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={className}
      >
        <rect x="2" y="2" width="9" height="9" rx="1.5" fill="#0078D4" />
        <rect x="13" y="2" width="9" height="9" rx="1.5" fill="#0078D4" />
        <rect x="2" y="13" width="9" height="9" rx="1.5" fill="#0078D4" />
        <rect x="13" y="13" width="9" height="9" rx="1.5" fill="#0078D4" />
      </svg>
    );
  }

  // 2. If a valid PID is provided, attempt to render the native extracted OS icon first
  if (pid !== undefined && pid > 0 && !imgFailed) {
    return (
      <img
        src={`${API_ORIGIN}/api/process/${pid}/icon`}
        alt={name}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className={`object-contain inline-block rounded-xs shrink-0 ${className}`}
        onError={() => setImgFailed(true)}
      />
    );
  }

  // 2. Microsoft Edge
  if (lower.includes('edge') || lower.includes('msedge')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <defs>
          <linearGradient id="edgeGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0C59A4" />
            <stop offset="100%" stopColor="#114A8B" />
          </linearGradient>
          <linearGradient id="edgeGrad2" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#00A88F" />
            <stop offset="100%" stopColor="#0078D4" />
          </linearGradient>
        </defs>
        <path
          d="M21.5 14.5c-.5 4-4 7-8.5 7-5 0-9-4-9-9 0-4.5 3.5-8.2 8-8.5 1.5 0 2.5.5 3.5 1.5-2.5 1-4 3-4 5.5 0 3 2.5 5 5.5 5 1.8 0 3.2-.8 4.5-1.5z"
          fill="url(#edgeGrad1)"
        />
        <path
          d="M12 2C6.5 2 2 6.5 2 12c0 2.2.7 4.2 2 5.8C5.5 11 9 7.5 14.5 6.5c1.2-.2 2.5-.2 3.5 0C16.5 3.8 14.4 2 12 2z"
          fill="url(#edgeGrad2)"
        />
      </svg>
    );
  }

  // 3. Google Chrome
  if (lower.includes('chrome')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <circle cx="12" cy="12" r="10" fill="#ffffff" />
        <path d="M12 2a10 10 0 0 1 8.66 5H12l-2.6 4.5L5 4.34A9.96 9.96 0 0 1 12 2z" fill="#EA4335" />
        <path d="M22 12a9.96 9.96 0 0 1-4.34 8.23L13.3 13.5l1.8-3.5h7.2A9.9 9.9 0 0 1 22 12z" fill="#FBBC05" />
        <path d="M12 22a9.96 9.96 0 0 1-8.23-4.34l5.36-9.28 2.6 4.5L7.7 20.2c1.3.5 2.7.8 4.3.8z" fill="#34A853" />
        <circle cx="12" cy="12" r="4.5" fill="#4285F4" />
        <circle cx="12" cy="12" r="3.5" fill="#ffffff" />
        <circle cx="12" cy="12" r="2.8" fill="#1A73E8" />
      </svg>
    );
  }

  // 4. Visual Studio Code
  if (lower.includes('code') || lower.includes('vs code') || lower.includes('vscode')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <path
          d="M17.5 2.5l-9.8 8.8L3 8l-1.5 1 2.5 3-2.5 3 1.5 1 4.7-3.3 9.8 8.8 4.5-2V4.5l-4.5-2z"
          fill="#007ACC"
        />
        <path d="M17.5 2.5L7.7 11.3l9.8 8.7 4.5-2V4.5l-4.5-2z" fill="#0065A9" />
        <path d="M17.5 16.5l-7.7-5.2 7.7-5.2v10.4z" fill="#1F9CF0" />
      </svg>
    );
  }

  // 4.1 Snipping Tool / Screen Sketch
  if (lower.includes('snippingtool') || lower.includes('screensketch') || lower.includes('snip')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect width="24" height="24" rx="5" fill="#0284c7" />
        <circle cx="8" cy="8" r="3" stroke="#fff" strokeWidth="1.5" fill="none" />
        <circle cx="8" cy="16" r="3" stroke="#fff" strokeWidth="1.5" fill="none" />
        <path d="M10 9.5L18 17M10 14.5L18 7" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  // 4.2 Antigravity IDE
  if (lower.includes('antigravity')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect width="24" height="24" rx="5" fill="#4f46e5" />
        <path d="M12 4L4 18h16L12 4z" stroke="#38bdf8" strokeWidth="1.5" fill="none" />
        <circle cx="12" cy="13" r="2.5" fill="#38bdf8" />
      </svg>
    );
  }

  // 4.3 SubstationSynk
  if (lower.includes('substation') || lower.includes('synk')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect width="24" height="24" rx="5" fill="#059669" />
        <path d="M7 12h10M12 7l5 5-5 5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  // 5. Visual Studio
  if (lower.includes('devenv') || lower.includes('visual studio')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <path
          d="M17 2l-9.5 8.5L3 7.5 1.5 8.5 4 12l-2.5 3.5 1.5 1 4.5-3 9.5 8.5 5-2.5V4.5L17 2z"
          fill="#5C2D91"
        />
        <path d="M17 6.5L9.5 12 17 17.5V6.5z" fill="#865FC5" />
      </svg>
    );
  }

  // 6. Windows Terminal
  if (lower.includes('terminal')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect x="2" y="3" width="20" height="18" rx="3" fill="#4D4D4D" />
        <path d="M6 7l5 5-5 5" stroke="#4EC9B0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="13" y1="17" x2="18" y2="17" stroke="#D4D4D4" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  // 7. Windows PowerShell
  if (lower.includes('powershell')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect x="2" y="3" width="20" height="18" rx="3" fill="#012456" />
        <path d="M7 8l5 4-5 4" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="13" y1="16" x2="17" y2="16" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  // 8. Command Prompt
  if (lower.includes('cmd') || lower.includes('command prompt')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect x="2" y="3" width="20" height="18" rx="3" fill="#0C0C0C" />
        <path d="M6 8l4 4-4 4" stroke="#CCCCCC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="12" y1="16" x2="16" y2="16" stroke="#CCCCCC" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  // 9. Windows Explorer
  if (lower.includes('explorer')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <path d="M3 5a2 2 0 0 1 2-2h4.5a2 2 0 0 1 1.6.8L12.5 6H19a2 2 0 0 1 2 2v2H3V5z" fill="#FFA000" />
        <rect x="3" y="8" width="18" height="13" rx="2" fill="#FFCA28" />
      </svg>
    );
  }

  // 10. Task Manager
  if (lower.includes('taskmgr') || lower.includes('task manager')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect x="2" y="3" width="20" height="18" rx="3" fill="#1F2937" />
        <path
          d="M4 14h3l2-5 3 8 2-6 2 4h4"
          fill="none"
          stroke="#10B981"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // 11. Antigravity IDE
  if (lower.includes('antigravity')) {
    return (
      <div
        className={`rounded-lg bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white ${className}`}
        style={{ width: size, height: size }}
      >
        <Zap size={Math.round(size * 0.7)} fill="currentColor" />
      </div>
    );
  }

  // 12. Discord
  if (lower.includes('discord')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect width="24" height="24" rx="5" fill="#5865F2" />
        <path
          d="M18.5 6.5A14.5 14.5 0 0 0 14.9 5.4a.2.2 0 0 0-.2.1c-.2.3-.4.7-.5 1-1.5-.2-3-.2-4.4 0-.1-.3-.3-.7-.5-1a.2.2 0 0 0-.2-.1 14.5 14.5 0 0 0-3.6 1.1.2.2 0 0 0-.1.1C3.2 10.1 2.6 13.6 3 17a.2.2 0 0 0 .1.1 14.6 14.6 0 0 0 4.4 2.2.2.2 0 0 0 .2-.1c.3-.5.7-1 1-1.5a.2.2 0 0 0-.1-.2c-.5-.2-1-.4-1.4-.7a.2.2 0 0 1 0-.3c.1-.1.2-.2.3-.2 2.8 1.3 5.9 1.3 8.7 0 .1 0 .2.1.3.2a.2.2 0 0 1 0 .3c-.4.3-.9.5-1.4.7a.2.2 0 0 0-.1.2c.3.5.7 1 1 1.5a.2.2 0 0 0 .2.1 14.6 14.6 0 0 0 4.4-2.2.2.2 0 0 0 .1-.1c.5-4-.8-7.5-2.5-10.5a.2.2 0 0 0-.1-.1zM9 14.3c-.8 0-1.5-.7-1.5-1.6 0-.9.7-1.6 1.5-1.6s1.5.7 1.5 1.6c0 .9-.7 1.6-1.5 1.6zm6 0c-.8 0-1.5-.7-1.5-1.6 0-.9.7-1.6 1.5-1.6s1.5.7 1.5 1.6c0 .9-.7 1.6-1.5 1.6z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  // 13. Slack
  if (lower.includes('slack')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <rect width="24" height="24" rx="5" fill="#4A154B" />
        <circle cx="9" cy="7" r="1.5" fill="#E01E5A" />
        <rect x="8" y="10" width="3" height="7" rx="1.5" fill="#36C5F0" />
        <circle cx="15" cy="17" r="1.5" fill="#2EB67D" />
        <rect x="13" y="7" width="3" height="7" rx="1.5" fill="#ECB22E" />
      </svg>
    );
  }

  // 14. Spotify
  if (lower.includes('spotify')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
        <circle cx="12" cy="12" r="10" fill="#1DB954" />
        <path d="M6.5 9.5c3-1 7.5-.8 10.5.8" stroke="#000" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M7.5 12.3c2.4-.8 6-.6 8.5.7" stroke="#000" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M8.5 15c2-.6 4.8-.4 6.8.6" stroke="#000" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    );
  }

  // Default Fallback: Clean Monogram Badge with dynamic gradient
  const initial = name.trim().charAt(0).toUpperCase() || 'A';
  const charCode = initial.charCodeAt(0);
  const colors = [
    'from-blue-600 to-indigo-600',
    'from-emerald-600 to-teal-600',
    'from-amber-600 to-orange-600',
    'from-purple-600 to-violet-600',
    'from-rose-600 to-pink-600',
    'from-cyan-600 to-sky-600',
  ];
  const color = colors[charCode % colors.length];

  return (
    <div
      className={`rounded-lg bg-gradient-to-tr ${color} flex items-center justify-center text-white font-bold font-mono text-[11px] shadow-2xs ${className}`}
      style={{ width: size, height: size }}
    >
      {initial}
    </div>
  );
};

