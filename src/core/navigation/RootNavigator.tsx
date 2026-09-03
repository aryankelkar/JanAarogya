/**
 * Root navigator switching between Auth flow and Role-specific navigators.
 * Aligned with Architecture.md §2 and §12.
 */

import React from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { useAuth } from '../../features/auth/hooks/useAuth';
import { AuthNavigator } from '../../features/auth/navigation/AuthNavigator';
import { PatientNavigator } from './PatientNavigator';
import { AshaNavigator } from './AshaNavigator';
import { DoctorNavigator } from './DoctorNavigator';
import { ChemistNavigator } from './ChemistNavigator';
import { AdminNavigator } from './AdminNavigator';
import { colors } from '../theme';

export const RootNavigator: React.FC = () => {
  const { isAuthenticated, currentRole, isInitializing } = useAuth();

  if (isInitializing) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer
      documentTitle={{
        enabled: true,
        formatter: (options) => {
          return options?.title ? `${options.title} | Jan-Aarogya` : 'Jan-Aarogya';
        },
      }}
    >
      {!isAuthenticated ? (
        <AuthNavigator />
      ) : (
        <>
          {currentRole === 'patient' && <PatientNavigator />}
          {currentRole === 'asha' && <AshaNavigator />}
          {currentRole === 'doctor' && <DoctorNavigator />}
          {currentRole === 'chemist' && <ChemistNavigator />}
          {currentRole === 'admin' && <AdminNavigator />}
        </>
      )}
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
