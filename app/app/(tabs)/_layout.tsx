import { Tabs } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { useTheme } from '@/src/ui/theme';

type IconName = SymbolViewProps['name'];

function TabIcon({ name, color }: { name: IconName; color: ColorValue }) {
  return <SymbolView name={name} tintColor={color} size={26} />;
}

export default function TabLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.background, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        // Android: bez tego pasek zakładek staje nad klawiaturą i zasłania wyniki wyszukiwania.
        tabBarHideOnKeyboard: true,
        // Przy dużej czcionce nazwy zakładek były ucinane („Mój rad…”); ikony i etykiety dla czytnika zostają.
        tabBarAllowFontScaling: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Mój radar',
          tabBarIcon: ({ color }) => (
            <TabIcon name={{ ios: 'dot.radiowaves.left.and.right', android: 'radar', web: 'radar' }} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="w-drodze"
        options={{
          title: 'W drodze',
          tabBarIcon: ({ color }) => (
            <TabIcon name={{ ios: 'arrow.triangle.branch', android: 'route', web: 'route' }} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="weszlo"
        options={{
          title: 'Weszło',
          tabBarIcon: ({ color }) => (
            <TabIcon name={{ ios: 'doc.text', android: 'description', web: 'description' }} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="prawo"
        options={{
          title: 'Prawo',
          tabBarIcon: ({ color }) => (
            <TabIcon name={{ ios: 'books.vertical', android: 'menu_book', web: 'menu_book' }} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="tematy"
        options={{
          title: 'Tematy',
          tabBarIcon: ({ color }) => <TabIcon name={{ ios: 'tag', android: 'sell', web: 'sell' }} color={color} />,
        }}
      />
    </Tabs>
  );
}
