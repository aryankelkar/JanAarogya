/**
 * Production Login Screen entry wrapper.
 * Delegates directly to AuthNavigator for clean separation between Patient and Staff access.
 * Aligned with Design.md §4, PRD.md §2, and Production Authentication Specs.
 */

import React from 'react';
import { AuthNavigator } from '../navigation/AuthNavigator';

export interface LoginScreenProps {
  onNavigateToRegister?: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = () => {
  return <AuthNavigator />;
};
