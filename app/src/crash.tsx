import React from 'react';
import { ScrollView, Text, View } from 'react-native';

type Props = { children: React.ReactNode };
type State = { error: Error | null };

/** If a screen throws, show what happened instead of closing the app, so it can be reported. */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }
  componentDidMount() {
    const g = globalThis as unknown as { ErrorUtils?: { setGlobalHandler(f: (e: Error, fatal?: boolean) => void): void } };
    // Errors outside rendering (timers, promises) would close the app; show them instead.
    g.ErrorUtils?.setGlobalHandler((e) => this.setState({ error: e }));
  }
  render() {
    if (!this.state.error) return this.props.children;
    const e = this.state.error;
    return (
      <View style={{ flex: 1, backgroundColor: '#0f1f3d', padding: 20, paddingTop: 60 }}>
        <Text style={{ color: '#ffc400', fontSize: 22, fontWeight: '800' }}>HataHati hit a problem</Text>
        <Text style={{ color: '#fff', marginVertical: 10 }}>Please send a screenshot of this screen to the HataHati team.</Text>
        <ScrollView style={{ backgroundColor: '#16294a', padding: 12, borderRadius: 10 }}>
          <Text selectable style={{ color: '#fff', fontSize: 12 }}>{String(e.message)}{'\n\n'}{String(e.stack ?? '').slice(0, 2500)}</Text>
        </ScrollView>
      </View>
    );
  }
}
