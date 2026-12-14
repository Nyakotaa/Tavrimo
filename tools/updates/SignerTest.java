import java.nio.file.*;
import java.util.*;

public final class SignerTest {
    public static void main(String[] args) throws Exception {
        Path home=Path.of(System.getProperty("user.home"),".tavrimo-signing");
        if(Files.exists(home))throw new AssertionError("Tests require an empty temporary home");
        char[] pass=UUID.randomUUID().toString().toCharArray();
        TavrimoSigner.run(pass);
        byte[] key=Files.readAllBytes(home.resolve("tavrimo.p12"));
        byte[] apk=Files.readAllBytes(Path.of("Tavrimo-Mobile.apk"));
        try{
            TavrimoSigner.run("incorrect test password".toCharArray());
            throw new AssertionError("Wrong password accepted");
        }catch(java.io.IOException expected){
            if(!expected.getMessage().contains("пароль"))throw expected;
        }
        if(!Arrays.equals(apk,Files.readAllBytes(Path.of("Tavrimo-Mobile.apk"))))throw new AssertionError("APK changed");
        Files.move(Path.of("Tavrimo-Mobile.apk"),Path.of("first.apk"));
        TavrimoSigner.run(pass);
        if(!Arrays.equals(key,Files.readAllBytes(home.resolve("tavrimo.p12"))))throw new AssertionError("Key replaced");
        Files.delete(home.resolve("tavrimo.p12"));
        try{
            TavrimoSigner.run(pass);
            throw new AssertionError("Lost key replaced silently");
        }catch(java.io.IOException expected){
            if(!expected.getMessage().contains("резервную"))throw expected;
        }
        System.out.println("Signing, reuse, password failure and lost-key tests passed");
    }
}
