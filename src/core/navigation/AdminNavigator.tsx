/**
 * Administrative Stack Navigator for Jan-Aarogya.
 * Connects all administrative, provisioning, and system management screens.
 * Aligned with Architecture.md §2, §7, PRD.md §8, and Admin UX Specs.
 */

import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AdminStackParamList } from '../../types/navigation';
import { AdminDashboardScreen } from '../../features/admin/screens/AdminDashboardScreen';
import { AdminUsersScreen } from '../../features/admin/screens/AdminUsersScreen';
import { CreateDoctorScreen } from '../../features/admin/screens/CreateDoctorScreen';
import { CreateASHAWorkerScreen } from '../../features/admin/screens/CreateASHAWorkerScreen';
import { CreateChemistScreen } from '../../features/admin/screens/CreateChemistScreen';
import { UserDetailsScreen } from '../../features/admin/screens/UserDetailsScreen';
import { FacilityManagementScreen } from '../../features/admin/screens/FacilityManagementScreen';
import { AdminInventoryScreen } from '../../features/admin/screens/AdminInventoryScreen';
import { CatchmentManagementScreen } from '../../features/admin/screens/CatchmentManagementScreen';
import { SystemHealthScreen } from '../../features/admin/screens/SystemHealthScreen';
import { AuditLogScreen } from '../../features/admin/screens/AuditLogScreen';
import { RegisterPatientScreen } from '../../features/patient/screens/RegisterPatientScreen';
import { AppProfileScreen } from '../../features/common/screens/AppProfileScreen';
import { colors } from '../theme';

const Stack = createNativeStackNavigator<AdminStackParamList>();

export const AdminNavigator: React.FC = () => {
  return (
    <Stack.Navigator
      initialRouteName="AdminOverview"
      screenOptions={{
        headerShown: false,
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.textPrimary,
      }}
    >
      <Stack.Screen
        name="AdminOverview"
        component={AdminDashboardScreen}
        options={{ title: 'Admin Console' }}
      />
      <Stack.Screen
        name="AdminUsers"
        component={AdminUsersScreen}
        options={{ title: 'User Directory' }}
      />
      <Stack.Screen
        name="CreateDoctor"
        component={CreateDoctorScreen}
        options={{ title: 'Provision Doctor' }}
      />
      <Stack.Screen
        name="CreateASHAWorker"
        component={CreateASHAWorkerScreen}
        options={{ title: 'Provision ASHA Worker' }}
      />
      <Stack.Screen
        name="CreateChemist"
        component={CreateChemistScreen}
        options={{ title: 'Provision Chemist' }}
      />
      <Stack.Screen
        name="AdminInventory"
        component={AdminInventoryScreen}
        options={{ title: 'Pharmacy Inventory' }}
      />
      <Stack.Screen
        name="CreatePatient"
        component={RegisterPatientScreen}
        options={{ title: 'Register Patient' }}
      />
      <Stack.Screen
        name="UserDetails"
        component={UserDetailsScreen}
        options={{ title: 'User Details' }}
      />
      <Stack.Screen
        name="FacilityManagement"
        component={FacilityManagementScreen}
        options={{ title: 'Healthcare Facilities' }}
      />
      <Stack.Screen
        name="CatchmentManagement"
        component={CatchmentManagementScreen}
        options={{ title: 'Catchment Allocations' }}
      />
      <Stack.Screen
        name="SystemHealth"
        component={SystemHealthScreen}
        options={{ title: 'System Diagnostics' }}
      />
      <Stack.Screen
        name="AuditLog"
        component={AuditLogScreen}
        options={{ title: 'Audit Trail' }}
      />
      <Stack.Screen
        name="AdminProfile"
        component={AppProfileScreen}
        options={{ title: 'Admin Profile' }}
      />
    </Stack.Navigator>
  );
};
