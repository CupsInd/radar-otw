import { Suspense } from 'react';
import RadarOtwApp from '@/components/RadarOtwApp';

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="map-loading-screen">
          <span>Menyiapkan RadarOTW...</span>
        </div>
      }
    >
      <RadarOtwApp />
    </Suspense>
  );
}
