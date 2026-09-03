/**
 * Chemist Operations Tab Navigator for Jan-Aarogya.
 * Connects Pharmacy Dashboard, Dispensing Console, Facility Inventory, and Staff Profile.
 *
 * Aligned with Architecture.md §2, PRD.md §14, and Role-Based Navigation Standards.
 */

import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ChemistTabParamList } from '../../types/navigation';
import { ChemistDashboardScreen } from '../../features/chemist/screens/ChemistDashboardScreen';
import { ChemistDispensingScreen } from '../../features/chemist/screens/ChemistDispensingScreen';
import { ChemistInventoryScreen } from '../../features/chemist/screens/ChemistInventoryScreen';
import { AppProfileScreen } from '../../features/common/screens/AppProfileScreen';
import { AppIcon, AppIconName } from '../../components/icons/AppIcon';
import { colors, roleColors } from '../theme';

const Tab = createBottomTabNavigator<ChemistTabParamList>();

export const ChemistNavigator: React.FC = () => {
  return (
    <Tab.Navigator
      initialRouteName="ChemistDashboard"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: roleColors.chemist.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.borderLight,
        },
        tabBarIcon: ({ color }) => {
          let iconName: AppIconName = 'medication';
          if (route.name === 'ChemistDashboard') iconName = 'home';
          if (route.name === 'ChemistDispensing') iconName = 'medication';
          if (route.name === 'ChemistInventory') iconName = 'hospital';
          if (route.name === 'Profile') iconName = 'user';
          return <AppIcon name={iconName} size="sm" color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="ChemistDashboard"
        component={ChemistDashboardScreen}
        options={{ tabBarLabel: 'Dashboard' }}
      />
      <Tab.Screen
        name="ChemistDispensing"
        component={ChemistDispensingScreen}
        options={{ tabBarLabel: 'Dispense' }}
      />
      <Tab.Screen
        name="ChemistInventory"
        component={ChemistInventoryScreen}
        options={{ tabBarLabel: 'Inventory' }}
      />
      <Tab.Screen
        name="Profile"
        component={AppProfileScreen}
        options={{ tabBarLabel: 'Profile' }}
      />
    </Tab.Navigator>
  );
};
