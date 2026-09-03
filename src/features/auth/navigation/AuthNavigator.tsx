/**
 * Production Authentication Navigation Stack.
 * Seamless transitions between Role Selection, Patient Login, ASHA Login, Doctor Login, and Protected Admin Login.
 * Aligned with Design.md §4, §8, PRD.md §2, and Production Authentication Specs.
 */

import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { AuthEntryScreen } from '../screens/AuthEntryScreen';
import { PatientLoginScreen } from '../screens/PatientLoginScreen';
import { AshaLoginScreen } from '../screens/AshaLoginScreen';
import { DoctorLoginScreen } from '../screens/DoctorLoginScreen';
import { ChemistLoginScreen } from '../screens/ChemistLoginScreen';
import { AdminLoginScreen } from '../screens/AdminLoginScreen';
import { colors } from '../../../core/theme';

export type AuthScreenName = 'entry' | 'patientLogin' | 'ashaLogin' | 'doctorLogin' | 'chemistLogin' | 'adminLogin';

export const AuthNavigator: React.FC = () => {
  const [currentScreen, setCurrentScreen] = useState<AuthScreenName>('entry');

  const handlePatientSelect = () => {
    setCurrentScreen('patientLogin');
  };

  const handleAshaSelect = () => {
    setCurrentScreen('ashaLogin');
  };

  const handleDoctorSelect = () => {
    setCurrentScreen('doctorLogin');
  };

  const handleChemistSelect = () => {
    setCurrentScreen('chemistLogin');
  };

  const handleAdminSelect = () => {
    setCurrentScreen('adminLogin');
  };

  const handleBackToEntry = () => {
    setCurrentScreen('entry');
  };

  return (
    <View style={styles.container}>
      {currentScreen === 'entry' && (
        <AuthEntryScreen
          onSelectPatient={handlePatientSelect}
          onSelectAsha={handleAshaSelect}
          onSelectDoctor={handleDoctorSelect}
          onSelectChemist={handleChemistSelect}
          onSelectAdmin={handleAdminSelect}
        />
      )}

      {currentScreen === 'patientLogin' && (
        <PatientLoginScreen
          onLoginSuccess={() => {
            // Authentication state in useSessionStore / useAuth handles root navigation transition
          }}
          onBack={handleBackToEntry}
        />
      )}

      {currentScreen === 'ashaLogin' && (
        <AshaLoginScreen
          onBack={handleBackToEntry}
        />
      )}

      {currentScreen === 'doctorLogin' && (
        <DoctorLoginScreen
          onBack={handleBackToEntry}
        />
      )}

      {currentScreen === 'chemistLogin' && (
        <ChemistLoginScreen
          onBack={handleBackToEntry}
        />
      )}

      {currentScreen === 'adminLogin' && (
        <AdminLoginScreen
          onBack={handleBackToEntry}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
