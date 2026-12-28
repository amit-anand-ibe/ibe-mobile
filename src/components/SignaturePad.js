import React, { useMemo, useRef } from "react";
import {
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import PropTypes from "prop-types";

export const SIGNATURE_PAD_HEIGHT = 180;
export const DEFAULT_SIGNATURE_PAD_WIDTH = 320;

export const getSignaturePathData = (points = []) =>
  points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");

export const hasSignatureInk = (paths = []) =>
  paths.some((path) => Array.isArray(path) && path.length > 1);

const SignaturePad = ({
  paths,
  onChange,
  width,
  onWidthChange,
  placeholder,
  clearLabel,
  height = SIGNATURE_PAD_HEIGHT,
  showClear = true,
}) => {
  const pathsRef = useRef(paths);
  pathsRef.current = paths;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          const point = {
            x: Math.round(event.nativeEvent.locationX),
            y: Math.round(event.nativeEvent.locationY),
          };
          const nextPaths = [...pathsRef.current, [point]];
          pathsRef.current = nextPaths;
          onChangeRef.current(nextPaths);
        },
        onPanResponderMove: (event) => {
          const currentPaths = pathsRef.current;
          const currentPath = currentPaths[currentPaths.length - 1];
          if (!currentPath) {
            return;
          }
          const point = {
            x: Math.round(event.nativeEvent.locationX),
            y: Math.round(event.nativeEvent.locationY),
          };
          const previousPoint = currentPath[currentPath.length - 1];
          if (
            Math.abs(point.x - previousPoint.x) +
              Math.abs(point.y - previousPoint.y) <
            2
          ) {
            return;
          }
          const nextPaths = [
            ...currentPaths.slice(0, -1),
            [...currentPath, point],
          ];
          pathsRef.current = nextPaths;
          onChangeRef.current(nextPaths);
        },
      }),
    []
  );

  return (
    <View>
      <View
        style={[styles.pad, { height }]}
        onLayout={(event) =>
          onWidthChange(
            Math.round(event.nativeEvent.layout.width) ||
              DEFAULT_SIGNATURE_PAD_WIDTH
          )
        }
        {...panResponder.panHandlers}
      >
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
          {paths.map((path, index) => (
            <Path
              key={`signature-${index}`}
              d={getSignaturePathData(path)}
              fill="none"
              stroke="#111827"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </Svg>
        {!paths.length && <Text style={styles.placeholder}>{placeholder}</Text>}
      </View>
      {showClear && (
        <TouchableOpacity
          style={styles.clearButton}
          onPress={() => {
            pathsRef.current = [];
            onChange([]);
          }}
          accessibilityRole="button"
        >
          <Text style={styles.clearText}>{clearLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

SignaturePad.propTypes = {
  paths: PropTypes.array.isRequired,
  onChange: PropTypes.func.isRequired,
  width: PropTypes.number.isRequired,
  onWidthChange: PropTypes.func.isRequired,
  placeholder: PropTypes.string,
  clearLabel: PropTypes.string,
  height: PropTypes.number,
  showClear: PropTypes.bool,
};

const styles = StyleSheet.create({
  pad: {
    borderWidth: 1,
    borderColor: "#b9d5ef",
    borderRadius: 8,
    backgroundColor: "#fbfdff",
    overflow: "hidden",
    justifyContent: "center",
  },
  placeholder: {
    position: "absolute",
    alignSelf: "center",
    color: "#9ca3af",
    fontSize: 16,
  },
  clearButton: {
    alignSelf: "flex-end",
    paddingVertical: 8,
  },
  clearText: {
    color: "#005eb8",
    fontWeight: "600",
  },
});

export default SignaturePad;
