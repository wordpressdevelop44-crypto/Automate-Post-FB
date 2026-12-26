import React from "react";
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export type StyleName = "white-box" | "green-dark";

export type FactReelProps = {
  title: string;
  lines: string[];
  outro?: string[];
  /** path relatif terhadap assets/, mis. "raw/abcd-jalan.mp4" */
  background?: string;
  /** detik awal potongan pada video sumber */
  startFromSec?: number;
  /** path relatif terhadap assets/, mis. "music/lagu.mp3" */
  music?: string;
  /** volume dasar musik (0–1) sebelum fade */
  musicVolume?: number;
  /** mulai lagu dari detik ke-n (variasi antar video) */
  musicStartSec?: number;
  durationSec: number;
  /** jeda muncul antar baris (detik) */
  lineIntervalSec: number;
  /** gaya overlay per akun */
  styleName?: StyleName;
  /** tambahkan "• " di awal tiap butir (matikan jika teks sudah punya penanda sendiri) */
  bullet?: boolean;
};

// Gaya "white-box": meniru referensi akun 1 (teks hitam bold, latar putih per baris).
const whiteHighlight: React.CSSProperties = {
  background: "#fff",
  color: "#000",
  padding: "4px 14px",
  borderRadius: 8,
  boxDecorationBreak: "clone",
  WebkitBoxDecorationBreak: "clone",
  lineHeight: 1.55,
};

// Gaya "green-dark": pendekatan referensi akun 4 (judul hijau, teks putih, video digelapkan).
const greenBody: React.CSSProperties = {
  color: "#fff",
  textShadow: "0 2px 8px rgba(0,0,0,.85)",
  lineHeight: 1.4,
};

const Fade: React.FC<{ at: number; children: React.ReactNode }> = ({ at, children }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [at, at + 8], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return <div style={{ opacity }}>{children}</div>;
};

export const FactReel: React.FC<FactReelProps> = ({
  title,
  lines,
  outro,
  background,
  startFromSec = 0,
  music,
  musicVolume = 0.5,
  musicStartSec = 0,
  lineIntervalSec,
  styleName = "white-box",
  bullet = true,
}) => {
  const { fps, durationInFrames } = useVideoConfig();
  const start = Math.round(fps * 0.4);
  const step = Math.round(fps * lineIntervalSec);
  const green = styleName === "green-dark";
  const mark = (s: string, first = true) => (bullet && first ? `• ${s}` : s);

  return (
    <AbsoluteFill style={{ background: "linear-gradient(#6aa7d8, #3b4a5a)" }}>
      {background ? (
        <OffthreadVideo
          src={staticFile(background)}
          trimBefore={Math.round(startFromSec * fps)}
          muted
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : null}
      {green ? <AbsoluteFill style={{ background: "rgba(0,0,0,.5)" }} /> : null}
      {music ? (
        <Audio
          src={staticFile(music)}
          trimBefore={Math.round(musicStartSec * fps)}
          volume={(f) =>
            // fade in 0,5 dtk di awal dan fade out 1,5 dtk di akhir, volume dasar rendah agar tidak menutupi teks
            musicVolume *
            interpolate(
              f,
              [0, Math.round(fps * 0.5), durationInFrames - Math.round(fps * 1.5), durationInFrames - 1],
              [0, 1, 1, 0],
              { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
            )
          }
        />
      ) : null}

      <AbsoluteFill style={{ padding: "260px 70px 0 70px", fontFamily: "Arial, Helvetica, sans-serif" }}>
        <Fade at={0}>
          <div style={{ textAlign: "center", marginBottom: 36 }}>
            {green ? (
              <span
                style={{
                  fontFamily: "Arial, Helvetica, sans-serif",
                  fontWeight: 800,
                  fontSize: 84,
                  color: "#35d12c",
                  textShadow: "0 3px 10px rgba(0,0,0,.8)",
                }}
              >
                {title}
              </span>
            ) : (
              <span
                style={{
                  display: "inline-block",
                  background: "#fff",
                  borderRadius: 14,
                  padding: "8px 28px",
                  fontFamily: "Impact, 'Arial Black', sans-serif",
                  fontSize: 84,
                  letterSpacing: 2,
                  color: "#fff",
                  WebkitTextStroke: "6px #000",
                  paintOrder: "stroke fill",
                  textShadow: "5px 5px 0 #d4001a",
                }}
              >
                {title}
              </span>
            )}
          </div>
        </Fade>

        <div style={{ fontSize: green ? 46 : 44, fontWeight: 700, textAlign: green ? "center" : "left" }}>
          {lines.map((line, i) => (
            <Fade key={i} at={start + i * step}>
              <div style={{ marginBottom: green ? 22 : 6 }}>
                <span style={green ? greenBody : whiteHighlight}>{mark(line)}</span>
              </div>
            </Fade>
          ))}
          {outro && outro.length > 0 ? (
            <Fade at={start + lines.length * step}>
              <div style={{ marginTop: green ? 10 : 0 }}>
                {outro.map((o, i) => (
                  <div key={i} style={{ marginBottom: green ? 10 : 6 }}>
                    <span style={green ? greenBody : whiteHighlight}>{mark(o, i === 0)}</span>
                  </div>
                ))}
              </div>
            </Fade>
          ) : null}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
