'use client';

import dynamic from 'next/dynamic';

export const GameDetailModal = dynamic(() => import('./GameDetailModal'));
export const AddGameModal = dynamic(() => import('./AddGameModal'));
export const ExamineBacklogModal = dynamic(() => import('./ExamineBacklogModal'));
export const CameraCapture = dynamic(() => import('./CameraCapture'));
export const SettingsModal = dynamic(() => import('./SettingsModal'));
export const UserManagementModal = dynamic(() => import('./UserManagementModal'));
