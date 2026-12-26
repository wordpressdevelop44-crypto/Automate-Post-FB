import React from "react";
import { AbsoluteFill, Composition, useCurrentFrame, useVideoConfig } from "remotion";
import { FactReel, FactReelProps } from "./FactReel";

const FPS = 30;

const defaultProps: FactReelProps = {
  title: "DID YOU KNOW",
  lines: [
    "Contoh fakta pertama untuk pratinjau tampilan.",
    "Contoh fakta kedua yang sedikit lebih panjang untuk menguji baris yang terbungkus.",
    "Contoh fakta ketiga berisi angka 1234.",
  ],
  outro: ["Enjoyed the video?", "A quick sub would mean a lot! ❤️"],
  durationSec: 15,
  lineIntervalSec: 1,
  styleName: "white-box",
  bullet: true,
};

// Video uji: menampilkan detik berjalan, untuk membuktikan pemotongan segmen benar.
const TestPattern: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = Math.floor(frame / fps);
  const hue = (s * 23) % 360;
  return (
    <AbsoluteFill style={{ background: `hsl(${hue} 60% 45%)`, alignItems: "center", justifyContent: "flex-end", paddingBottom: 220 }}>
      <div style={{ fontFamily: "Arial", fontWeight: 800, fontSize: 150, color: "#fff" }}>
        {String(Math.floor(s / 60)).padStart(2, "0")}:{String(s % 60).padStart(2, "0")}
      </div>
    </AbsoluteFill>
  );
};

export const Root: React.FC = () => (
  <>
    <Composition
      id="FactReel"
      component={FactReel}
      width={1080}
      height={1920}
      fps={FPS}
      durationInFrames={FPS * 15}
      defaultProps={defaultProps}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round(FPS * props.durationSec),
      })}
    />
    <Composition id="TestPattern" component={TestPattern} width={360} height={640} fps={FPS} durationInFrames={FPS * 150} />
  </>
);
