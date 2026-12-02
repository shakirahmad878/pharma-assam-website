import React from 'react';
import { StatusBar } from 'react-native';
import './src/services/location/backgroundTelemetry';
import { RootNavigator } from './src/navigation/RootNavigator';

export default function App() {
  return (
    <>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      <RootNavigator />
    </>
  );
}
