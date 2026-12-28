const NextButtonQuery = `[client-ve-type="36841"] button`

class YTMusicCrossfader {
    constructor() {
        this.crossfadeDuration = 10; // Total crossfade duration (in seconds)

        this.fadeInMSPerAttempt = 10; // How much fade-in will wait between attempts (in milliseconds)
        this.fadeInMaxAttempts = 100; // Amount of attempts before giving up

        this.audioContext = null;
        this.currentTrack = null;
        this.isInitialized = false;
        this.isCrossfading = false;

        this.fadeInTimeoutID = 0;

        console.log('[Crossfader] Initializing...');
        this.setupCrossfader();
    }

    async setupCrossfader() {
        while (!document.querySelector("video")) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        
        if (this.isInitialized) return;
        this.initializeAudio();
    }

    setupEvents(videoElement) {
        videoElement.addEventListener('play', () => {
            console.log('[Crossfader] New track started, resetting state');
            this.isCrossfading = false;
            this.resetGain(1);

            clearTimeout(this.fadeInTimeoutID);
        });

        videoElement.addEventListener('seeked', (event) => {
            console.log("[Crossfader] Video timer changed, resetting state")
            this.isCrossfading = false;
            this.resetGain(1);
            
            clearTimeout(this.fadeInTimeoutID);
        })
    }

    async initializeAudio() {
        try {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();

            const videoElement = document.querySelector('video');
            if (!videoElement) throw new Error('No video element found');

            this.currentTrack = this.createTrack(videoElement);

            this.setupEvents(videoElement);

            this.isInitialized = true;
            console.log('[Crossfader] Audio initialized');
            this.startMonitoring();
        } catch (error) {
            console.error('[Crossfader] Initialization error:', error);
        }
    }

    createTrack(videoElement) {
        try {
            // Check if the video element already has a connected source
            if (this.currentTrack?.element === videoElement) {
                console.log('[Crossfader] Reusing current track');
                return this.currentTrack; // Reuse the existing track
            }

            console.log('[Crossfader] Creating new track');
            const source = this.audioContext.createMediaElementSource(videoElement);
            const gain = this.audioContext.createGain();

            source.connect(gain);
            gain.connect(this.audioContext.destination);

            gain.gain.setValueAtTime(1, this.audioContext.currentTime); // Start at full volume

            return { element: videoElement, source, gain };
        } catch (error) {
            console.error('[Crossfader] Error creating track:', error);
        }
    }

    // Create a new gain value to avoid any residual fade-out effect
    resetGain(value) {
        // Safely disconnects the previous gain (So that it doesn't get bassboosted lol)
        this.currentTrack.gain.disconnect();
        this.currentTrack.source.disconnect(this.currentTrack.gain);
        
        const newGain = this.audioContext.createGain();
        
        this.currentTrack.source.connect(newGain);
        newGain.connect(this.audioContext.destination);

        newGain.gain.setValueAtTime(value, this.audioContext.currentTime);

        this.currentTrack.gain = newGain;
    }

    getTimeRemaining() {
        const video = this.currentTrack?.element;
        if (!video) return null;

        return video.duration - video.currentTime;
    }

    async beginCrossfade(fadeDuration) {
        if (this.isCrossfading) return;

        console.log('[Crossfader] Starting crossfade');
        this.isCrossfading = true;

        try {
            const fadeOutDuration = fadeDuration * 2 / 3; // Longer fade-out for smoother transition
            const fadeInDuration = fadeDuration / 3; // Shorter fade-in for quick transition

            const fadeOutStartTime = this.audioContext.currentTime;
            const fadeOutEndTime = fadeOutStartTime + fadeOutDuration;

            // Fade out the current track
            console.log('[Crossfader] Fading out current track');
            this.currentTrack.gain.gain.setValueAtTime(1, fadeOutStartTime);
            this.currentTrack.gain.gain.linearRampToValueAtTime(0, fadeOutEndTime);

            // Wait for the fade-out to complete before starting the next track
            if (this.fadeInTimeoutID) clearTimeout(this.fadeInTimeoutID)
            this.fadeInTimeoutID = setTimeout(async () => {
                if (!this.isCrossfading || this.currentTrack.element?.paused) return; // Step out if the music was swapped during fadeOut

                console.log('[Crossfader] Fade-out complete, triggering next track');
                await this.prepareAndFadeInNextTrack(fadeInDuration);
            }, fadeOutDuration * 1000);
        } catch (error) {
            console.error('[Crossfader] Error during crossfade:', error);
            this.isCrossfading = false;
        }
    }

    async prepareAndFadeInNextTrack(fadeInDuration) {
        try {
            const nextButton = document.querySelector(NextButtonQuery);
            if (!nextButton) throw new Error('Next button not found');

            // Trigger the next track
            nextButton.click();
            console.log('[Crossfader] Next track triggered');

            // Wait for the new video element to load
            var attempts = 0;
            while (document.querySelector('video')?.audioTracks[0]?.id == undefined) {
                if (++attempts > this.fadeInMaxAttempts) break;
                
                // Alert about the delay every 10 attempts
                if (attempts % 10 == 0) {
                    console.log(
                        `%c[Crossfader] Waiting for VideoElement (Elapsed ${this.fadeInMSPerAttempt*(attempts)}ms)`,
                        "color: orange; font-size: 1rem"
                    );
                }

                await new Promise((resolve) => setTimeout(resolve, this.fadeInMSPerAttempt));
            }
            
            const videoElement = document.querySelector('video');
            if (!videoElement) throw new Error('New video element not found');

            // Create a new track for the next video
            const newTrack = this.createTrack(videoElement);

            // Start the new track at volume 0 and fade it in
            console.log('[Crossfader] Fading in new track');
            newTrack.gain.gain.setValueAtTime(0, this.audioContext.currentTime);
            newTrack.gain.gain.linearRampToValueAtTime(1, this.audioContext.currentTime + fadeInDuration);

            videoElement.play();
            this.currentTrack = newTrack; // Replace currentTrack with the new one
            console.log('[Crossfader] New track playing and fading in');
        } catch (error) {
            console.error('[Crossfader] Error preparing next track:', error);
        } finally {
            this.isCrossfading = false;
        }
    }

    checkAndStartCrossfade() {
        if (this.isCrossfading || !this.isInitialized) return;

        const remainingTime = this.getTimeRemaining();
        if (remainingTime !== null && remainingTime <= this.crossfadeDuration && !this.currentTrack.element?.paused) {
            // User may have advanced the music further than expected
            this.beginCrossfade(remainingTime);
        }
    }

    startMonitoring() {
        setInterval(() => {
            this.checkAndStartCrossfade();
        }, 250); // Check 4 times per second
    }
}

new YTMusicCrossfader();