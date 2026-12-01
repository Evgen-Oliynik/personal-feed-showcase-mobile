import { DarkTheme, DefaultTheme, ThemeProvider, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import AppTabs from '@/components/app-tabs';
import { loadTopics } from '@/lib/topics-store';

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const router = useRouter();

  // First launch: with no stored topics there is no feed to show yet, so start on Topics.
  useEffect(() => {
    let cancelled = false;
    loadTopics().then((topics) => {
      if (!cancelled && topics.length === 0) router.navigate('/topics');
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AppTabs />
    </ThemeProvider>
  );
}
