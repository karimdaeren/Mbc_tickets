import * as Notifications from 'expo-notifications';

const SATURDAY = 7; // expo-notifications counts weekdays from Sunday = 1

/**
 * A Saturday morning nudge. It only opens the app: nothing is bought without a tap.
 * Rescheduling is idempotent, so this can run on every launch.
 */
export async function scheduleSaturdayReminder(): Promise<void> {
  try {
    const { granted } = await Notifications.getPermissionsAsync();
    if (!granted) {
      const asked = await Notifications.requestPermissionsAsync();
      if (!asked.granted) return;
    }
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.scheduleNotificationAsync({
      content: { title: 'Samedi gratuit', body: 'Ton billet MBC du jour est à un tap.' },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: SATURDAY,
        hour: 8,
        minute: 30,
      },
    });
  } catch {
    // notifications are optional, never block the app on them
  }
}
