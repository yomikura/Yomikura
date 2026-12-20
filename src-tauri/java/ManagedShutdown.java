package yomikura;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;

/** The desktop host closes its private pipe to request a normal JVM shutdown. */
public final class ManagedShutdown {
    private ManagedShutdown() {}

    public static void main(String[] args) throws ReflectiveOperationException {
        // The host starts us in the verified runtime-temp folder. Obtain paths
        // from the filesystem instead of the Windows launcher's legacy code page.
        Path temp = Path.of("").toAbsolutePath().normalize();
        if (!temp.getFileName().toString().equalsIgnoreCase("runtime-temp")) {
            throw new IllegalStateException("Unexpected managed library directory");
        }
        Path root = temp.getParent();
        // The server embeds the root in a Logback format string. Its own
        // rolling logger treats literal percent signs as conversion tokens.
        String location = root.toString();
        if (location.contains("%")) {
            Path parentPath = Path.of("..").toAbsolutePath().normalize();
            if (!root.equals(parentPath)) throw new IllegalStateException("Library path changed");
            location = "..";
        }
        System.setProperty("suwayomi.tachidesk.config.server.rootDir", location);
        // JNA loads its DLL through a legacy Windows path. Leave native
        // extraction in the JVM's default temp folder for non-ASCII paths.
        if (!temp.toString().chars().allMatch(c -> c < 128)) {
            String nativeTemp = System.getenv("TEMP");
            if (nativeTemp != null && Path.of(nativeTemp).isAbsolute()) {
                System.setProperty("jna.tmpdir", nativeTemp);
            }
        }
        System.setProperty("java.io.tmpdir", temp.toString());

        InputStream parent = System.in;
        Thread watcher = new Thread(() -> {
            try {
                while (parent.read() != -1) {
                    // No commands. Only the end of this stream matters.
                }
            } catch (IOException disconnected) {
                // Windows can report a broken pipe instead of EOF.
            }
            System.exit(0);
        }, "Yomikura parent");
        watcher.setDaemon(true);
        watcher.start();
        Class.forName("suwayomi.tachidesk.MainKt")
            .getMethod("main", String[].class).invoke(null, (Object) args);
    }
}
