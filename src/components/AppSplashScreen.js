import { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  StyleSheet,
} from "react-native";
import PropTypes from "prop-types";
import splashImage from "../assets/images/ibe-splash.png";

const AppSplashScreen = ({ visible, ready, onFinish }) => {
  const fadeValue = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!visible || !ready) {
      return undefined;
    }

    const fadeTimeout = setTimeout(() => {
      Animated.timing(fadeValue, {
        toValue: 0,
        duration: 250,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          onFinish();
        }
      });
    }, 150);

    return () => clearTimeout(fadeTimeout);
  }, [fadeValue, onFinish, ready, visible]);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {}}
    >
      <Animated.View
        style={[styles.container, { opacity: fadeValue }]}
        testID="app-splash"
      >
        <Image source={splashImage} style={styles.image} resizeMode="contain" />
        <ActivityIndicator
          style={styles.indicator}
          size="small"
          color="#005eb8"
        />
      </Animated.View>
    </Modal>
  );
};

AppSplashScreen.propTypes = {
  onFinish: PropTypes.func.isRequired,
  ready: PropTypes.bool.isRequired,
  visible: PropTypes.bool.isRequired,
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    backgroundColor: "#ffffff",
    justifyContent: "center",
  },
  image: {
    width: 220,
    height: undefined,
    aspectRatio: 861 / 316,
  },
  indicator: {
    marginTop: 32,
  },
});

export default AppSplashScreen;
